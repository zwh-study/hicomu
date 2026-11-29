import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { addMember, createCommunity, createHome, getMembership } from '../lib/communities'
import { installPlugin } from '../lib/plugins/host'
import { getPlugin } from '../lib/plugins/registry'
import { createBlogPost } from '../lib/blog'
import { hideContent, loadContent } from '../lib/content'
import {
  attachBlogsToSpace,
  listBlogPlacements,
  listBlogPool,
  listBlogTargets,
  originalOf,
  publishBlogToSpaces,
  setBlogPlacements,
  syncBlogPlacements,
} from '../lib/blog-republish'
import { readMedia, saveMedia } from '../lib/media'
import { p } from '../lib/paths'
import { signSession } from '../lib/auth'
import { POST as placementsRoute } from '../app/api/blog/placements/route'
import { GET as poolRoute } from '../app/api/blog/pool/route'
import { POST as attachRoute } from '../app/api/blog/pool/attach/route'
import type { Space, User } from '../lib/types'

let dir: string
let alice: User
let bob: User

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-republish-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  alice = (await findUser('alice'))!
  bob = (await findUser('bob'))!
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

async function blogSpace(owner: string, slug: string): Promise<Space> {
  const community = await createCommunity({ owner, name: slug, slug })
  await installPlugin(community.id, 'blog')
  return community
}

async function post(space: Space, title: string, body = '正文', media: string[] = []) {
  return createBlogPost({
    community: space,
    plugin: getPlugin('blog'),
    author: alice,
    title,
    body,
    media,
    visibility: 'members',
  })
}

describe('multi-placement blogs', () => {
  it('publishes one blog in several spaces under the same original id', async () => {
    const source = await blogSpace('alice', 'source')
    const home = await createHome({ owner: 'alice' })
    const item = await post(source, '同一篇博客')

    const targets = await listBlogTargets({ author: alice, originalId: originalOf(item) })
    expect(targets.find((target) => target.spaceId === source.id)?.visible).toBe(true)
    expect(targets.find((target) => target.spaceId === home.id)?.published).toBe(false)

    await publishBlogToSpaces({ source, item, actor: alice, targetSpaceIds: [home.id] })
    const homeCopy = (await loadContent(home.id, 'blog'))[0]
    expect(homeCopy.originalId).toBe(item.id)
    expect(homeCopy.title).toBe('同一篇博客')
    // The source still exists: this is reuse, not a move.
    expect((await loadContent(source.id, 'blog')).some((row) => row.id === item.id)).toBe(true)

    const placements = await listBlogPlacements({ author: alice, originalId: item.id })
    expect(placements.map((placement) => placement.spaceId).sort()).toEqual([source.id, home.id].sort())
  })

  it('copies images and syncs edits to every placement', async () => {
    const source = await blogSpace('alice', 'sync-source')
    const target = await blogSpace('alice', 'sync-target')
    const saved = await saveMedia({ spaceId: source.id, uploader: 'alice', bytes: PNG, mime: 'image/png' })
    const item = await post(source, '带图', `正文\n\n![](${saved.url})`, [saved.url])
    await publishBlogToSpaces({ source, item, actor: alice, targetSpaceIds: [target.id] })

    const copy = (await loadContent(target.id, 'blog'))[0]
    expect(copy.body).toContain(`/api/media/${target.id}/`)
    expect((await readMedia(target.id, copy.media[0].split('/').pop()!)).mime).toBe('image/png')

    const extra = await saveMedia({ spaceId: source.id, uploader: 'alice', bytes: PNG, mime: 'image/png' })
    await syncBlogPlacements({
      source,
      item,
      actor: alice,
      title: '改过的标题',
      body: `新正文\n\n![](${extra.url})`,
    })
    const synced = (await loadContent(target.id, 'blog'))[0]
    expect(synced.title).toBe('改过的标题')
    expect(synced.body).toContain(`/api/media/${target.id}/`)
    expect(synced.body).not.toContain(`/api/media/${source.id}/`)

    // Running the same sync again reuses mediaMap instead of copying the image again.
    const mediaCount = (await readdir(p.spaceMedia(target.id))).length
    await syncBlogPlacements({
      source,
      item,
      actor: alice,
      title: '改过的标题',
      body: `新正文\n\n![](${extra.url})`,
    })
    expect((await readdir(p.spaceMedia(target.id))).length).toBe(mediaCount)
  })

  it('toggles placements on and off without deleting the asset', async () => {
    const source = await blogSpace('alice', 'toggle-source')
    const other = await blogSpace('alice', 'toggle-other')
    const item = await post(source, '开关')
    await publishBlogToSpaces({ source, item, actor: alice, targetSpaceIds: [other.id] })

    // Uncheck the other space: its placement is hidden, not hard-deleted.
    await setBlogPlacements({ source, item, actor: alice, spaceIds: [source.id] })
    const hidden = (await loadContent(other.id, 'blog')).find((row) => originalOf(row) === item.id)!
    expect(hidden.hiddenAt).not.toBeNull()
    expect(hidden.hiddenBy).toBe('alice')
    expect((await listBlogTargets({ author: alice, originalId: item.id })).find(
      (target) => target.spaceId === other.id,
    )?.restorable).toBe(true)

    // Re-check it: the same placement comes back.
    await setBlogPlacements({ source, item, actor: alice, spaceIds: [source.id, other.id] })
    const restored = (await loadContent(other.id, 'blog')).find((row) => originalOf(row) === item.id)!
    expect(restored.hiddenAt).toBeNull()
    expect((await loadContent(other.id, 'blog')).filter((row) => originalOf(row) === item.id)).toHaveLength(1)
  })

  it('never re-shows a placement a moderator hid', async () => {
    const source = await blogSpace('alice', 'mod-source')
    const target = await blogSpace('bob', 'mod-target')
    await addMember(target.id, 'alice')
    const item = await post(source, '审核')
    await publishBlogToSpaces({ source, item, actor: alice, targetSpaceIds: [target.id] })
    const copy = (await loadContent(target.id, 'blog')).find((row) => originalOf(row) === item.id)!

    await hideContent({
      community: target,
      item: copy,
      actor: bob,
      membership: await getMembership(target.id, 'bob'),
    })
    const targetInfo = (await listBlogTargets({ author: alice, originalId: item.id })).find(
      (entry) => entry.spaceId === target.id,
    )!
    expect(targetInfo.visible).toBe(false)
    expect(targetInfo.restorable).toBe(false)

    await setBlogPlacements({ source, item, actor: alice, spaceIds: [source.id, target.id] })
    const after = (await loadContent(target.id, 'blog')).find((row) => originalOf(row) === item.id)!
    expect(after.hiddenAt).not.toBeNull()
  })

  it('rejects non-authors', async () => {
    const source = await blogSpace('alice', 'auth-source')
    const home = await createHome({ owner: 'alice' })
    const item = await post(source, '我的')
    await expect(
      publishBlogToSpaces({ source, item, actor: bob, targetSpaceIds: [home.id] }),
    ).rejects.toThrow('forbidden')
    await expect(
      setBlogPlacements({ source, item, actor: bob, spaceIds: [source.id] }),
    ).rejects.toThrow('forbidden')
  })

  it('exposes the publish-location route to the author only', async () => {
    const source = await blogSpace('alice', 'route-source')
    const home = await createHome({ owner: 'alice' })
    const item = await post(source, '接口')

    const request = (username: string) =>
      new Request('http://localhost/api/blog/placements', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `hicomu_session=${encodeURIComponent(signSession(username))}`,
        },
        body: JSON.stringify({
          sourceSpaceId: source.id,
          contentId: item.id,
          spaceIds: [source.id, home.id],
        }),
      })

    const denied = await placementsRoute(request('bob'))
    expect(denied.status).toBe(403)

    const ok = await placementsRoute(request('alice'))
    expect(ok.status).toBe(200)
    expect((await loadContent(home.id, 'blog')).some((row) => row.originalId === item.id)).toBe(true)
  })
})

describe('the personal blog pool', () => {
  it('folds every placement into one pool entry and marks the current space', async () => {
    const source = await blogSpace('alice', 'pool-source')
    const home = await createHome({ owner: 'alice' })
    const item = await post(source, '池里的博客')
    await publishBlogToSpaces({ source, item, actor: alice, targetSpaceIds: [home.id] })

    const atHome = await listBlogPool({ author: alice, targetSpaceId: home.id })
    expect(atHome).toHaveLength(1)
    expect(atHome[0].originalId).toBe(item.id)
    expect(atHome[0].here).toBe(true)
    expect(atHome[0].hereVisible).toBe(true)
    expect(atHome[0].locations.map((location) => location.spaceId).sort()).toEqual(
      [source.id, home.id].sort(),
    )

    const elsewhere = await listBlogPool({ author: alice, targetSpaceId: 'not-here' })
    expect(elsewhere[0].here).toBe(false)
  })

  it('attaches picked blogs and skips ones already in the space', async () => {
    const source = await blogSpace('alice', 'attach-source')
    const target = await blogSpace('alice', 'attach-target')
    const item = await post(source, '挂过来')

    const first = await attachBlogsToSpace({
      target,
      actor: alice,
      items: [{ spaceId: source.id, contentId: item.id }],
    })
    expect(first).toEqual({ attached: 1, skipped: 0 })
    expect((await loadContent(target.id, 'blog')).filter((row) => originalOf(row) === item.id)).toHaveLength(1)

    const again = await attachBlogsToSpace({
      target,
      actor: alice,
      items: [{ spaceId: source.id, contentId: item.id }],
    })
    expect(again).toEqual({ attached: 0, skipped: 1 })
    expect((await loadContent(target.id, 'blog')).filter((row) => originalOf(row) === item.id)).toHaveLength(1)
  })

  it('serves the pool and attaches only where the caller can write', async () => {
    const source = await blogSpace('alice', 'pool-api-source')
    const target = await blogSpace('alice', 'pool-api-target')
    const item = await post(source, '接口池')

    const pool = await poolRoute(
      new Request(`http://localhost/api/blog/pool?targetSpaceId=${target.id}`, {
        headers: { cookie: `hicomu_session=${encodeURIComponent(signSession('alice'))}` },
      }),
    )
    expect(pool.status).toBe(200)
    const poolBody = (await pool.json()) as { items: Array<{ originalId: string; here: boolean }> }
    expect(poolBody.items.find((entry) => entry.originalId === item.id)?.here).toBe(false)

    const attach = (username: string) =>
      attachRoute(
        new Request('http://localhost/api/blog/pool/attach', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: `hicomu_session=${encodeURIComponent(signSession(username))}`,
          },
          body: JSON.stringify({
            targetSpaceId: target.id,
            items: [{ spaceId: source.id, contentId: item.id }],
          }),
        }),
      )

    // Bob has no membership in Alice's target community.
    expect((await attach('bob')).status).toBe(403)
    expect((await attach('alice')).status).toBe(200)
    expect((await loadContent(target.id, 'blog')).some((row) => row.originalId === item.id)).toBe(true)
  })
})

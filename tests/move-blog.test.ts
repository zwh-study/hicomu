import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { addMember, createCommunity, createHome } from '../lib/communities'
import { installPlugin } from '../lib/plugins/host'
import { getPlugin } from '../lib/plugins/registry'
import { createBlogPost, listBlogPosts } from '../lib/blog'
import { hideContent, loadContent } from '../lib/content'
import { moveBlogPost } from '../lib/move-blog'
import { loadPersonalContent } from '../lib/personal-content'
import { readMedia, saveMedia } from '../lib/media'
import type { Space, User } from '../lib/types'

let dir: string
let alice: User
let bob: User

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-move-'))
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

async function blogCommunity(owner: string, slug: string): Promise<Space> {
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

describe('moving blog posts (personal assets v1)', () => {
  it('moves a post from a community to the owner home and hides the source', async () => {
    const source = await blogCommunity('alice', 'source')
    const home = await createHome({ owner: 'alice' })
    const item = await post(source, '要搬的文章')

    const moved = await moveBlogPost({ from: source, to: home, item, actor: alice })
    expect(moved.spaceId).toBe(home.id)
    expect(moved.title).toBe('要搬的文章')

    const sourceItem = (await loadContent(source.id, 'blog')).find((entry) => entry.id === item.id)!
    expect(sourceItem.movedAt).not.toBeNull()
    expect(sourceItem.movedToSpaceId).toBe(home.id)
    expect(sourceItem.movedToContentId).toBe(moved.id)
    expect(await listBlogPosts({ community: source, viewer: alice, membership: null })).toHaveLength(0)
    expect((await listBlogPosts({ community: home, viewer: alice, membership: null })).map((row) => row.id)).toEqual([
      moved.id,
    ])
  })

  it('copies media bytes into the destination and rewrites markdown URLs', async () => {
    const source = await blogCommunity('alice', 'media-source')
    const home = await createHome({ owner: 'alice' })
    const saved = await saveMedia({ spaceId: source.id, uploader: 'alice', bytes: PNG, mime: 'image/png' })
    const item = await post(source, '带图文章', `正文\n\n![](${saved.url})`, [saved.url])

    const moved = await moveBlogPost({ from: source, to: home, item, actor: alice })
    expect(moved.body).toContain(`/api/media/${home.id}/`)
    expect(moved.body).not.toContain(`/api/media/${source.id}/`)
    expect(moved.media).toHaveLength(1)
    expect(moved.media[0]).toContain(`/api/media/${home.id}/`)
    const file = moved.media[0].split('/').pop()!
    expect((await readMedia(home.id, file)).mime).toBe('image/png')
  })

  it('moves between two communities where the author is a member', async () => {
    const source = await blogCommunity('alice', 'from-community')
    const target = await blogCommunity('bob', 'to-community')
    await addMember(target.id, 'alice')
    const item = await post(source, '跨社区')

    const moved = await moveBlogPost({ from: source, to: target, item, actor: alice })
    expect(moved.spaceId).toBe(target.id)
    expect((await loadContent(target.id, 'blog')).some((row) => row.id === moved.id)).toBe(true)
  })

  it('refuses non-authors, hidden rows, and destinations without blog', async () => {
    const source = await blogCommunity('alice', 'guarded')
    const plain = await createCommunity({ owner: 'alice', name: 'No blog', slug: 'no-blog' })
    const home = await createHome({ owner: 'alice' })
    const item = await post(source, '不能乱搬')

    await expect(moveBlogPost({ from: source, to: home, item, actor: bob })).rejects.toThrow('forbidden')
    await expect(moveBlogPost({ from: source, to: plain, item, actor: alice })).rejects.toThrow(
      'plugin_disabled',
    )

    const raw = (await loadContent(source.id, 'blog')).find((row) => row.id === item.id)!
    await hideContent({ community: source, item: raw, actor: alice, membership: null })
    const hidden = (await loadContent(source.id, 'blog')).find((row) => row.id === item.id)!
    await expect(moveBlogPost({ from: source, to: home, item: hidden, actor: alice })).rejects.toThrow(
      'hidden_content',
    )

    const movedOnce = await post(source, '只搬一次')
    await moveBlogPost({ from: source, to: home, item: movedOnce, actor: alice })
    const movedRaw = (await loadContent(source.id, 'blog')).find((row) => row.id === movedOnce.id)!
    await expect(moveBlogPost({ from: source, to: home, item: movedRaw, actor: alice })).rejects.toThrow(
      'already_moved',
    )
  })

  it('lists the user’s current blog posts and move destinations', async () => {
    const source = await blogCommunity('alice', 'list-source')
    const target = await blogCommunity('bob', 'list-target')
    await addMember(target.id, 'alice')
    await createHome({ owner: 'alice' })
    await post(source, '我的文章')

    const data = await loadPersonalContent(alice)
    expect(data.posts.map((row) => row.title)).toContain('我的文章')
    expect(data.destinations.some((row) => row.kind === 'home')).toBe(true)
    expect(data.destinations.some((row) => row.id === target.id)).toBe(true)
    expect(data.destinations.some((row) => row.id === source.id)).toBe(true)
  })
})

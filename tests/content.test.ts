import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createUser, findUser } from '../lib/users'
import { addMember, createCommunity, getMembership } from '../lib/communities'
import { canModerate, createContent, hideContent, listContentView, updateContent } from '../lib/content'
import { listCommunityAudit } from '../lib/audit'
import { officialPlugins } from '../lib/plugins/registry'
import type { Community, User } from '../lib/types'

let dir: string
let alice: User
let bob: User
let carol: User
let root: User

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-content-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
  await createAdminUser({ username: 'root', password: 'password123', displayName: 'Root', avatarColor: '#111827' })
  alice = (await findUser('alice'))!
  bob = (await findUser('bob'))!
  carol = (await findUser('carol'))!
  root = (await findUser('root'))!
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

async function post(community: Community, author: User, body: string, anonymous = false) {
  return createContent({
    community,
    plugin: officialPlugins.feed,
    author,
    body,
    media: [],
    anonymous,
    visibility: 'members',
  })
}

// Distinct createdAt values keep newest-first ordering deterministic.
function tick(ms = 5): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('content', () => {
  it('creates a normal post and lists it with the author', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Feed', slug: 'feed-test' })
    await addMember(community.id, 'bob')
    const item = await post(community, bob, '你好')
    const views = await listContentView({ community, pluginId: 'feed', viewer: bob })
    expect(views).toHaveLength(1)
    expect(views[0].authorUsername).toBe('bob')
    expect(views[0].mine).toBe(true)
    expect(item.id).toBe(views[0].id)
    expect(views[0].anonymous).toBe(false)
  })

  it('strips the author of anonymous posts from members, community admins, and owners', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Anon', slug: 'anon-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'carol', 'admin')
    await post(community, bob, '匿名说一句', true)

    // The author always sees themselves.
    expect((await listContentView({ community, pluginId: 'feed', viewer: bob }))[0].authorUsername).toBe('bob')
    // A plain member (not the author).
    expect((await listContentView({ community, pluginId: 'feed', viewer: carol }))[0].authorUsername).toBeNull()
    // The community owner gets no exception.
    expect((await listContentView({ community, pluginId: 'feed', viewer: alice }))[0].authorUsername).toBeNull()
    // A site admin does.
    expect((await listContentView({ community, pluginId: 'feed', viewer: root }))[0].authorUsername).toBe('bob')
  })

  it('never reveals the author to moderators, even after they hide the anonymous post', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'AnonHide', slug: 'anon-hide' })
    const item = await post(community, bob, '藏起来了', true)
    const ownerMembership = (await getMembership(community.id, 'alice'))!
    await hideContent({ community, item, actor: alice, membership: ownerMembership })
    const views = await listContentView({ community, pluginId: 'feed', viewer: alice })
    expect(views).toHaveLength(1)
    expect(views[0].authorUsername).toBeNull()
    expect(views[0].hiddenAt).not.toBeNull()
  })

  it('hides content from members but keeps it visible to moderators and the author', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Hide', slug: 'hide-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'carol')
    const item = await post(community, bob, '要删的')
    const bobMembership = (await getMembership(community.id, 'bob'))!
    await hideContent({ community, item, actor: bob, membership: bobMembership })

    // A plain member no longer sees it.
    expect(await listContentView({ community, pluginId: 'feed', viewer: carol })).toHaveLength(0)
    // The owner (moderator) still does.
    expect(await listContentView({ community, pluginId: 'feed', viewer: alice })).toHaveLength(1)
    // So does the author, with hiddenAt set.
    expect((await listContentView({ community, pluginId: 'feed', viewer: bob }))[0].hiddenAt).not.toBeNull()

    const audit = await listCommunityAudit(community.id)
    expect(audit[0].action).toBe('content.hide')
    expect(audit[0].targetId).toBe(item.id)
  })

  it('rejects anonymous posts when the plugin does not support them', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'NoAnon', slug: 'no-anon' })
    await expect(
      createContent({
        community,
        plugin: officialPlugins.chat,
        author: alice,
        body: 'x',
        media: [],
        anonymous: true,
        visibility: 'members',
      }),
    ).rejects.toThrow('anonymous_not_supported')
  })

  it('only lets the author edit, and records the edit time', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Edit', slug: 'edit-test' })
    await addMember(community.id, 'bob')
    const item = await post(community, bob, '原文')
    await expect(updateContent({ community, item, actor: carol, body: '偷改' })).rejects.toThrow('forbidden')

    const edited = await updateContent({ community, item, actor: bob, body: '  改过  ' })
    expect(edited.body).toBe('改过')
    expect(edited.editedAt).not.toBeNull()
    const views = await listContentView({ community, pluginId: 'feed', viewer: bob })
    expect(views[0].body).toBe('改过')
    expect(views[0].editedAt).toBe(edited.editedAt)
  })

  it('only lets the author or a moderator hide content', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'HidePerm', slug: 'hide-perm' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'carol')
    const item = await post(community, bob, '不许动')
    const carolMembership = (await getMembership(community.id, 'carol'))!
    await expect(
      hideContent({ community, item, actor: carol, membership: carolMembership }),
    ).rejects.toThrow('forbidden')
  })

  it('clamps requested visibility to the community and plugin ceiling', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Vis', slug: 'vis-content' })
    const clamped = await createContent({
      community,
      plugin: officialPlugins.feed,
      author: alice,
      body: '公开？',
      media: [],
      anonymous: false,
      visibility: 'public',
    })
    expect(clamped.visibility).toBe('members')

    const publicCommunity: Community = { ...community, visibility: 'public' }
    const openPlugin = { ...officialPlugins.feed, visibility: { default: 'members', max: 'public' } as const }
    const open = await createContent({
      community: publicCommunity,
      plugin: openPlugin,
      author: alice,
      body: '真公开',
      media: [],
      anonymous: false,
      visibility: 'public',
    })
    expect(open.visibility).toBe('public')
  })

  it('validates body, length, and media count', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Valid', slug: 'valid-test' })
    await expect(post(community, alice, '   ')).rejects.toThrow('empty_content')
    await expect(post(community, alice, 'x'.repeat(100_001))).rejects.toThrow('content_too_long')
    await expect(
      createContent({
        community,
        plugin: officialPlugins.feed,
        author: alice,
        body: 'media',
        media: Array.from({ length: 10 }, (_, i) => `m${i}`),
        anonymous: false,
        visibility: 'members',
      }),
    ).rejects.toThrow('too_many_media')
  })

  it('lists newest first and supports limit/before pagination', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Page', slug: 'page-test' })
    const a = await post(community, alice, 'a')
    await tick()
    const b = await post(community, alice, 'b')
    await tick()
    const c = await post(community, alice, 'c')

    const firstPage = await listContentView({ community, pluginId: 'feed', viewer: alice, limit: 2 })
    expect(firstPage.map((view) => view.body)).toEqual(['c', 'b'])
    expect(firstPage[0].id).toBe(c.id)

    const older = await listContentView({ community, pluginId: 'feed', viewer: alice, before: b.createdAt })
    expect(older.map((view) => view.body)).toEqual(['a'])
    expect(older[0].id).toBe(a.id)
  })

  it('reports moderation rights only for owner and admin roles', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Mod', slug: 'mod-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'carol', 'admin')
    expect(canModerate(community, await getMembership(community.id, 'alice'))).toBe(true)
    expect(canModerate(community, await getMembership(community.id, 'carol'))).toBe(true)
    expect(canModerate(community, await getMembership(community.id, 'bob'))).toBe(false)
    expect(canModerate(community, null)).toBe(false)
  })
})

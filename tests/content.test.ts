import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createUser, findUser } from '../lib/users'
import { addMember, createCommunity, getMembership } from '../lib/communities'
import {
  canModerate,
  createContent,
  hideContent,
  listContentView,
  loadContent,
  restoreContent,
  setContentFeatured,
  updateContent,
} from '../lib/content'
import { listCommunityAudit } from '../lib/audit'
import { p } from '../lib/paths'
import { readJsonl } from '../lib/store'
import { officialPlugins } from '../lib/plugins/registry'
import type { Space, User } from '../lib/types'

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

async function post(community: Space, author: User, body: string, anonymous = false) {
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
    expect(views[0].authorColor).toBe('#22c55e')
    expect(views[0].mine).toBe(true)
    expect(item.id).toBe(views[0].id)
    expect(views[0].anonymous).toBe(false)
  })

  it('stores categories, supports search/category filters, and toggles featured', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Cat', slug: 'cat-test' })
    await addMember(community.id, 'bob')
    const alpha = await createContent({
      community,
      plugin: officialPlugins.feed,
      author: alice,
      body: '苹果',
      media: [],
      anonymous: false,
      visibility: 'members',
      category: 'alpha',
    })
    await createContent({
      community,
      plugin: officialPlugins.feed,
      author: alice,
      body: '香蕉',
      media: [],
      anonymous: false,
      visibility: 'members',
      category: 'beta',
    })
    const base = { community, pluginId: 'feed', viewer: alice }
    expect((await listContentView({ ...base, categories: ['alpha'] })).map((item) => item.id)).toEqual([alpha.id])
    expect((await listContentView({ ...base, query: '香蕉' })).map((item) => item.body)).toEqual(['香蕉'])
    expect(await listContentView({ ...base, featuredOnly: true })).toHaveLength(0)

    await setContentFeatured({
      community,
      item: alpha,
      actor: alice,
      membership: await getMembership(community.id, 'alice'),
      featured: true,
    })
    await setContentFeatured({
      community,
      item: alpha,
      actor: alice,
      membership: await getMembership(community.id, 'alice'),
      featured: true,
    })
    const featured = await listContentView({ ...base, featuredOnly: true })
    expect(featured).toHaveLength(1)
    expect(featured[0].featuredAt).toBeTypeOf('number')

    await expect(
      setContentFeatured({
        community,
        item: alpha,
        actor: bob,
        membership: await getMembership(community.id, 'bob'),
        featured: false,
      }),
    ).rejects.toThrow('forbidden')

    await setContentFeatured({
      community,
      item: alpha,
      actor: alice,
      membership: await getMembership(community.id, 'alice'),
      featured: false,
    })
    expect(await listContentView({ ...base, featuredOnly: true })).toHaveLength(0)
  })

  it('strips the author of anonymous posts from members, community admins, owners, and site admins', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Anon', slug: 'anon-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'carol', 'admin')
    await post(community, bob, '匿名说一句', true)

    // The author always sees themselves.
    expect((await listContentView({ community, pluginId: 'feed', viewer: bob }))[0].authorUsername).toBe('bob')
    // A plain member (not the author). Avatar fields vanish with the identity too.
    const carolView = (await listContentView({ community, pluginId: 'feed', viewer: carol }))[0]
    expect(carolView.authorUsername).toBeNull()
    expect(carolView.authorColor).toBeNull()
    expect(carolView.authorImage).toBeNull()
    // The community owner gets no exception.
    expect((await listContentView({ community, pluginId: 'feed', viewer: alice }))[0].authorUsername).toBeNull()
    // Neither does a SITE admin in a read projection — only the audited unmask route may reveal.
    expect((await listContentView({ community, pluginId: 'feed', viewer: root }))[0].authorUsername).toBeNull()
    // An outsider sees null too.
    expect(
      (await listContentView({ community, pluginId: 'feed', viewer: { ...carol, username: 'ghost' } }))[0]
        .authorUsername,
    ).toBeNull()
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

  it('hides content from members and the author, keeping it only for moderators', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Hide', slug: 'hide-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'carol')
    const item = await post(community, bob, '要删的')
    const bobMembership = (await getMembership(community.id, 'bob'))!
    await hideContent({ community, item, actor: bob, membership: bobMembership })

    // A plain member no longer sees it.
    expect(await listContentView({ community, pluginId: 'feed', viewer: carol })).toHaveLength(0)
    // The owner (moderator) still does — they are the one who can restore it.
    expect(await listContentView({ community, pluginId: 'feed', viewer: alice })).toHaveLength(1)
    // The author's own view: hiding is their 删除 action, so the row disappears.
    expect(await listContentView({ community, pluginId: 'feed', viewer: bob })).toHaveLength(0)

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

  it('lets only a moderator restore hidden content, idempotently', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Restore', slug: 'restore-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'carol')
    const item = await post(community, bob, '要恢复的')
    const aliceMembership = (await getMembership(community.id, 'alice'))!
    const bobMembership = (await getMembership(community.id, 'bob'))!
    const carolMembership = (await getMembership(community.id, 'carol'))!

    await hideContent({ community, item, actor: alice, membership: aliceMembership })
    expect(await listContentView({ community, pluginId: 'feed', viewer: carol })).toHaveLength(0)
    const hidden = (await loadContent(community.id, 'feed')).find((entry) => entry.id === item.id)!

    // A hidden post is a moderation decision; its author cannot quietly put it back.
    await expect(
      restoreContent({ community, item: hidden, actor: bob, membership: bobMembership }),
    ).rejects.toThrow('forbidden')
    // Nor can an unrelated member.
    await expect(
      restoreContent({ community, item: hidden, actor: carol, membership: carolMembership }),
    ).rejects.toThrow('forbidden')

    await restoreContent({ community, item: hidden, actor: alice, membership: aliceMembership })
    const views = await listContentView({ community, pluginId: 'feed', viewer: carol })
    expect(views).toHaveLength(1)
    expect(views[0].hiddenAt).toBeNull()

    const audit = await listCommunityAudit(community.id)
    // Audit is newest-first.
    expect(audit.map((entry) => entry.action)).toEqual(['content.restore', 'content.hide'])

    // Already visible: a second restore must not append another event or audit row.
    const visible = (await loadContent(community.id, 'feed')).find((entry) => entry.id === item.id)!
    await restoreContent({ community, item: visible, actor: alice, membership: aliceMembership })
    expect(await listCommunityAudit(community.id)).toHaveLength(2)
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

    const publicCommunity: Space = { ...community, visibility: 'public' }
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

  it('refuses moderation rights from a membership of another community', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Foreign', slug: 'foreign-mod' })
    const other = await createCommunity({ owner: 'bob', name: 'Other', slug: 'foreign-other' })
    // `bob` is owner of `other`, a plain member-free party in `community`.
    const foreignMembership = (await getMembership(other.id, 'bob'))!
    expect(foreignMembership.role).toBe('owner')
    expect(foreignMembership.spaceId).toBe(other.id)
    expect(canModerate(community, foreignMembership)).toBe(false)

    // A forged owner membership carrying this community's id despite a foreign role is fine,
    // but a mismatched spaceId must never unlock hidden content.
    const item = await post(community, alice, '藏起来的')
    await hideContent({ community, item, actor: alice, membership: await getMembership(community.id, 'alice') })
    const bobView = await listContentView({
      community,
      pluginId: 'feed',
      viewer: bob,
      membership: foreignMembership,
    })
    expect(bobView).toHaveLength(0)
  })

  it('never stores public visibility for anonymous content', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'AnonVis', slug: 'anon-vis' })
    const publicCommunity: Space = { ...community, visibility: 'public' }
    const openPlugin = {
      ...officialPlugins.feed,
      visibility: { default: 'members', max: 'public' } as const,
    }
    const item = await createContent({
      community: publicCommunity,
      plugin: openPlugin,
      author: bob,
      body: '匿名但要公开？',
      media: [],
      anonymous: true,
      visibility: 'public',
    })
    expect(item.visibility).toBe('members')
    const views = await listContentView({ community: publicCommunity, pluginId: 'feed', viewer: bob })
    expect(views[0].visibility).toBe('members')
  })

  it('leaves no author trace when the author self-hides an anonymous post', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'AnonSelfHide', slug: 'anon-self-hide' })
    await addMember(community.id, 'bob')
    const item = await post(community, bob, '自己删匿名', true)
    const bobMembership = (await getMembership(community.id, 'bob'))!
    await hideContent({ community, item, actor: bob, membership: bobMembership })

    // No community audit row may name the author.
    const audit = await listCommunityAudit(community.id)
    expect(audit.some((event) => event.actor === 'bob')).toBe(false)
    expect(audit).toHaveLength(0)

    // The raw event carries no `by`.
    const events = await readJsonl<{ type: string; by?: string | null }>(
      p.spaceContent(community.id, 'feed'),
    )
    const hide = events.find((event) => event.type === 'hide')!
    expect(hide.by).toBeNull()

    // Still hidden for other members.
    await addMember(community.id, 'carol')
    expect(await listContentView({ community, pluginId: 'feed', viewer: carol })).toHaveLength(0)
  })

  it('names the moderator, never the author, when hiding an anonymous post', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'AnonModHide', slug: 'anon-mod-hide' })
    await addMember(community.id, 'bob')
    const item = await post(community, bob, '被告了', true)
    const aliceMembership = (await getMembership(community.id, 'alice'))!
    await hideContent({ community, item, actor: alice, membership: aliceMembership })

    const audit = await listCommunityAudit(community.id)
    expect(audit).toHaveLength(1)
    expect(audit[0].actor).toBe('alice')
    expect(audit[0].action).toBe('content.hide')
    expect(audit[0].targetId).toBe(item.id)
    // The audit row must not mention the author.
    expect(JSON.stringify(audit)).not.toContain('bob')

    const events = await readJsonl<{ type: string; by?: string | null }>(
      p.spaceContent(community.id, 'feed'),
    )
    expect(events.find((event) => event.type === 'hide')!.by).toBeNull()
  })

  it('does not append a second hide event or audit row when already hidden', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Idem', slug: 'idem-test' })
    await addMember(community.id, 'bob')
    const item = await post(community, bob, '删两次')
    const aliceMembership = (await getMembership(community.id, 'alice'))!
    // Hide once as the author (via a fresh copy so `item.hiddenAt` starts null).
    await hideContent({ community, item, actor: bob, membership: await getMembership(community.id, 'bob') })
    // Fetch the now-hidden record and hide again as a moderator.
    const [hidden] = await loadContent(community.id, 'feed')
    expect(hidden.hiddenAt).not.toBeNull()
    await hideContent({ community, item: hidden, actor: alice, membership: aliceMembership })

    const events = await readJsonl<{ type: string }>(p.spaceContent(community.id, 'feed'))
    expect(events.filter((event) => event.type === 'hide')).toHaveLength(1)
    expect(await listCommunityAudit(community.id)).toHaveLength(1)
  })

  it('measures the body cap in UTF-8 bytes and validates media', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Bytes', slug: 'bytes-test' })
    // 40_000 CJK glyphs = 120 000 UTF-8 bytes but only 40 000 UTF-16 units.
    await expect(post(community, alice, '中'.repeat(40_000))).rejects.toThrow('content_too_long')
    // 30 000 CJK glyphs = 90 000 bytes, under the cap.
    await expect(post(community, alice, '中'.repeat(30_000))).resolves.toBeTruthy()
    // Non-string media is rejected, not silently counted.
    await expect(
      createContent({
        community,
        plugin: officialPlugins.feed,
        author: alice,
        body: 'bad media',
        media: [1 as unknown as string],
        anonymous: false,
        visibility: 'members',
      }),
    ).rejects.toThrow('invalid_media')
  })
})

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import {
  addMember,
  createCommunity,
  createHome,
  ensureHomeForUser,
  getHomeBySlug,
  loadSpaces,
  saveSpaces,
} from '../lib/communities'
import { addFriend, areFriends, listFriendUsernames } from '../lib/dm'
import { homeAccess } from '../lib/visibility'
import { loadCommunityManifest } from '../lib/plugins/host'
import { getPlugin } from '../lib/plugins/registry'
import { blogExcerpt, createBlogPost, listBlogPosts } from '../lib/blog'
import { createContent, hideContent, loadContent, restoreContent } from '../lib/content'
import { saveMedia } from '../lib/media'
import type { Space, User } from '../lib/types'

let dir: string
let alice: User
let bob: User

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-homes-'))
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

describe('homes (M2.5)', () => {
  it('gives every account a public home by default outside the HC community', async () => {
    const home = await ensureHomeForUser('alice', 'Alice')
    expect(home).toMatchObject({
      kind: 'home',
      slug: 'alice',
      ownerUsername: 'alice',
      name: 'Alice 的家',
      visibility: 'public',
    })
    const again = await ensureHomeForUser('alice', 'Alice')
    expect(again.id).toBe(home.id)
    expect((await loadCommunityManifest(home.id)).plugins.map((install) => install.id)).toEqual([
      'space-header',
      'blog',
    ])
  })

  it('makes HC community members mutual friends and defaults their homes to friends-only', async () => {
    // `createCommunity` enforces the public slug rules (2 chars is too short); the
    // migration writes `hc` directly into spaces.json, so mirror that here.
    const hc = await createCommunity({ owner: 'alice', name: 'HC', slug: 'hc-site' })
    const spaces = await loadSpaces()
    spaces.find((space) => space.id === hc.id)!.slug = 'hc'
    await saveSpaces(spaces)
    await addMember(hc.id, 'bob')

    expect(await areFriends('alice', 'bob')).toBe(true)
    expect(await listFriendUsernames('alice')).toContain('bob')

    const home = await ensureHomeForUser('bob', 'Bob')
    expect(home.visibility).toBe('friends')
    expect(await homeAccess(home, alice)).toBe('friend')
  })

  it('creates a home with its header and personal blog modules', async () => {
    const home = await createHome({ owner: 'alice', name: 'Alice Home' })
    const manifest = await loadCommunityManifest(home.id)
    expect(manifest.plugins.map((install) => [install.id, install.enabled])).toEqual([
      ['space-header', true],
      ['blog', true],
    ])
    expect(manifest.layout).toEqual(['space-header', 'blog'])
    expect(manifest.portal?.modules.map((module) => module.pluginId)).toEqual([
      'space-header',
      'blog',
    ])
    expect((await getHomeBySlug('alice'))?.id).toBe(home.id)
  })

  it('lets only the owner write, and clamps post visibility to the home ceiling', async () => {
    const home = await createHome({ owner: 'alice', visibility: 'friends' })
    const plugin = getPlugin('blog')

    const post = await createBlogPost({
      community: home,
      plugin,
      author: alice,
      title: '朋友可见的文章',
      body: '正文',
      media: [],
      visibility: 'public',
    })
    // A friends-only home cannot contain a public post.
    expect(post.visibility).toBe('members')

    await expect(
      createContent({
        community: home,
        plugin,
        author: bob,
        body: '我也来写',
        media: [],
        anonymous: false,
        visibility: 'members',
      }),
    ).rejects.toThrow('forbidden')

    // The same post in a public home may be public; the kernel's ceiling is the space.
    const publicHome: Space = { ...home, visibility: 'public' }
    const publicPost = await createBlogPost({
      community: publicHome,
      plugin,
      author: alice,
      title: '公开的文章',
      body: '正文',
      media: [],
      visibility: 'public',
    })
    expect(publicPost.visibility).toBe('public')
  })

  it('hides a post from friends but keeps it restorable by the owner', async () => {
    const home = await createHome({ owner: 'alice', visibility: 'friends' })
    // Friends are the DM relation: they need a shared community to become friends.
    const shared = await createCommunity({ owner: 'alice', name: 'Shared', slug: 'shared' })
    await addMember(shared.id, 'bob')
    await addFriend('alice', 'bob')
    const plugin = getPlugin('blog')
    const post = await createBlogPost({
      community: home,
      plugin,
      author: alice,
      title: '要隐藏的',
      body: '正文',
      media: [],
      visibility: 'members',
    })

    await hideContent({ community: home, item: post, actor: alice, membership: null })

    // The owner is the home's moderator: the row stays visible so it can be restored.
    const ownerList = await listBlogPosts({ community: home, viewer: alice, membership: null })
    expect(ownerList.find((item) => item.id === post.id)?.hiddenAt).not.toBeNull()

    // A friend reading the same home does not see the hidden row at all.
    const friendList = await listBlogPosts({ community: home, viewer: bob, membership: null })
    expect(friendList.some((item) => item.id === post.id)).toBe(false)

    // Reload the hidden row: `restoreContent` no-ops on a stale object that still looks
    // visible, which is exactly what the route does before calling it.
    const hiddenItem = (await loadContent(home.id, 'blog')).find((item) => item.id === post.id)!
    await expect(
      restoreContent({ community: home, item: hiddenItem, actor: bob, membership: null }),
    ).rejects.toThrow('forbidden')
    await restoreContent({ community: home, item: hiddenItem, actor: alice, membership: null })
    const restored = await listBlogPosts({ community: home, viewer: bob, membership: null })
    expect(restored.find((item) => item.id === post.id)?.hiddenAt).toBeNull()
  })

  it('accepts media for a home under the same space directory and URL shape', async () => {
    const home = await createHome({ owner: 'alice' })
    const saved = await saveMedia({
      spaceId: home.id,
      uploader: 'alice',
      bytes: PNG,
      mime: 'image/png',
    })
    expect(saved.url).toMatch(new RegExp(`^/api/media/${home.id}/[a-f0-9-]+\\.png$`))
  })

  it('strips markdown for the home blog teaser', () => {
    expect(blogExcerpt('## 标题\n\n**粗体**与[链接](https://example.com)')).toContain('标题')
    expect(blogExcerpt('## 标题\n\n**粗体**')).not.toContain('##')
  })
})

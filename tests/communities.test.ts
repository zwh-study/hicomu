import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import {
  addMember,
  createCommunity,
  createHome,
  getCommunityById,
  getCommunityBySlug,
  getHomeBySlug,
  getHomeForUser,
  getMembership,
  getSpaceBySlug,
  leaveCommunity,
  loadCommunities,
  loadMembers,
  setMemberRole,
  transferOwnership,
} from '../lib/communities'
import { addFriend } from '../lib/dm'
import { clampContentVisibility, communityAccess, homeAccess, joinAccessFor, spaceAccess } from '../lib/visibility'
import { officialPlugins } from '../lib/plugins/registry'
import type { Space } from '../lib/types'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-communities-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('communities', () => {
  it('creates a private community with owner membership and standard plugins', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Test', slug: 'test-community' })
    expect(community.visibility).toBe('private')
    expect((await getMembership(community.id, 'alice'))?.role).toBe('owner')
    expect((await getCommunityBySlug('test-community'))?.id).toBe(community.id)
    expect((await getMembership((await getCommunityBySlug('test-community'))!.id, 'alice'))?.role).toBe('owner')
  })

  it('rejects duplicate and reserved slugs', async () => {
    await createCommunity({ owner: 'alice', name: 'One', slug: 'one-community' })
    await expect(createCommunity({ owner: 'alice', name: 'Two', slug: 'one-community' })).rejects.toThrow('slug_taken')
    await expect(createCommunity({ owner: 'alice', name: 'Admin', slug: 'admin' })).rejects.toThrow('invalid_slug')
  })

  it('does not let the owner leave without transferring', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Leave', slug: 'leave-test' })
    await expect(leaveCommunity(community.id, 'alice')).rejects.toThrow('owner_must_transfer')
    await addMember(community.id, 'bob')
    await transferOwnership(community.id, 'alice', 'bob')
    await leaveCommunity(community.id, 'alice')
    expect(await getMembership(community.id, 'alice')).toBeNull()
    expect((await getMembership(community.id, 'bob'))?.role).toBe('owner')
    expect((await getCommunityById(community.id))?.ownerUsername).toBe('bob')
  })

  it('rejects member ids that are not UUIDs before touching a path', async () => {
    await expect(loadMembers('../../etc')).rejects.toThrow('invalid_community_id')
  })

  it('refuses to promote anyone to owner via setMemberRole', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Role', slug: 'role-test' })
    await addMember(community.id, 'bob')
    await expect(setMemberRole(community.id, 'bob', 'owner' as never)).rejects.toThrow('cannot_change_owner')
  })

  it('clamps content visibility to the community and plugin ceiling', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Vis', slug: 'vis-test' })
    expect(clampContentVisibility(community, officialPlugins.feed, 'public')).toBe('members')
    const publicCommunity: Space = { ...community, visibility: 'public' }
    // The feed plugin now supports public items in public communities (探索).
    expect(clampContentVisibility(publicCommunity, officialPlugins.feed, 'public')).toBe('public')
    expect(
      clampContentVisibility(
        publicCommunity,
        { ...officialPlugins.feed, visibility: { default: 'members', max: 'members' } },
        'public',
      ),
    ).toBe('members')
    expect(clampContentVisibility(publicCommunity, officialPlugins.feed, 'garbage' as never)).toBe('members')
    expect(
      clampContentVisibility(publicCommunity, { ...officialPlugins.feed, visibility: { default: 'members', max: 'nope' as never } }, 'public'),
    ).toBe('members')
  })

  it('maps visibility to access', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Access', slug: 'access-test' })
    expect(communityAccess(null, community, null)).toBe('none')
    expect(communityAccess(null, { ...community, visibility: 'unlisted' }, null)).toBe('join-page')
    expect(communityAccess(null, { ...community, visibility: 'public' }, null)).toBe('public')
  })

  it('unlocks the private join card only when an invite code is in the link', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Invite', slug: 'invite-test' })
    expect(joinAccessFor(community, 'CODE123')).toBe('join')
    expect(joinAccessFor(community, ['CODE123'])).toBe('join')
    // A bare slug (no ?invite=) stays hidden: no existence leak.
    expect(joinAccessFor(community, undefined)).toBe('none')
    expect(joinAccessFor(community, '')).toBe('none')
    expect(joinAccessFor(community, '   ')).toBe('none')
    expect(joinAccessFor(community, [])).toBe('none')
    expect(joinAccessFor({ visibility: 'unlisted' }, undefined)).toBe('join-page')
    expect(joinAccessFor({ visibility: 'public' }, undefined)).toBe('public')
  })
})

describe('spaces (M1.5)', () => {
  it('creates a home whose address follows the HC号, one per user, separate from /c names', async () => {
    const home = await createHome({ owner: 'alice', name: 'Alice Home' })
    expect(home.kind).toBe('home')
    expect(home.slug).toBe('alice')
    expect(home.visibility).toBe('self')
    expect(await getMembership(home.id, 'alice')).toBeNull()
    expect((await getHomeForUser('alice'))?.id).toBe(home.id)
    expect((await getSpaceBySlug('alice'))?.id).toBe(home.id)
    expect((await getHomeBySlug('alice'))?.id).toBe(home.id)
    // `/c/<home>` must not resolve as a community.
    expect(await getCommunityBySlug('alice')).toBeNull()

    await expect(createHome({ owner: 'alice' })).rejects.toThrow('home_exists')

    // `/c/<slug>` and `/h/<slug>` are separate namespaces: a community slug does not
    // block the owner's home address (and each lookup only sees its own kind).
    const community = await createCommunity({ owner: 'bob', name: 'Bob Comm', slug: 'bob' })
    const bobHome = await createHome({ owner: 'bob' })
    expect((await getCommunityBySlug('bob'))?.id).toBe(community.id)
    expect((await getHomeBySlug('bob'))?.id).toBe(bobHome.id)
    expect((await loadCommunities()).map((space) => space.id)).toEqual([community.id])
  })

  it('allows an underscore HC号 as the home address', async () => {
    await createUser({
      username: 'alice_1',
      password: 'password123',
      displayName: 'Alice One',
      avatarColor: '#3b82f6',
    })
    const home = await createHome({ owner: 'alice_1' })
    expect(home.slug).toBe('alice_1')
    expect((await getHomeBySlug('alice_1'))?.id).toBe(home.id)
  })

  it('enforces home visibility: owner, friends, public, none', async () => {
    await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#ef4444' })
    const community = await createCommunity({ owner: 'alice', name: 'Access', slug: 'access-community' })
    await addMember(community.id, 'bob')
    await addFriend('alice', 'bob', community.id)

    const home = await createHome({ owner: 'alice', visibility: 'friends' })
    const alice = (await findUser('alice'))!
    const bob = (await findUser('bob'))!
    const carol = (await findUser('carol'))!

    expect(await homeAccess(home, alice)).toBe('owner')
    expect(await homeAccess(home, bob)).toBe('friend')
    expect(await homeAccess(home, carol)).toBe('none')
    expect(await spaceAccess(home, bob)).toBe('friend')
    expect(await homeAccess({ ...home, visibility: 'public' }, carol)).toBe('public')
    expect(await homeAccess({ ...home, visibility: 'self' }, bob)).toBe('none')
    expect(await homeAccess(home, null)).toBe('none')
  })
})

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import {
  addMember,
  createCommunity,
  getCommunityById,
  getCommunityBySlug,
  getMembership,
  leaveCommunity,
  loadMembers,
  setMemberRole,
  transferOwnership,
} from '../lib/communities'
import { clampContentVisibility, communityAccess, joinAccessFor } from '../lib/visibility'
import { officialPlugins } from '../lib/plugins/registry'
import type { Community } from '../lib/types'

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
    const publicCommunity: Community = { ...community, visibility: 'public' }
    expect(clampContentVisibility(publicCommunity, officialPlugins.feed, 'public')).toBe('members')
    expect(clampContentVisibility(publicCommunity, { ...officialPlugins.feed, visibility: { default: 'members', max: 'public' } }, 'public')).toBe('public')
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

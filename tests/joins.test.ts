import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { createCommunity, getMembership } from '../lib/communities'
import { attemptJoin, mintInvite, revokeInvite } from '../lib/joins'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-joins-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('joins', () => {
  it('joins with a valid invite code exactly once by default', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Join', slug: 'join-test' })
    const code = await mintInvite({ communityId: community.id, actor: 'alice', maxUses: 1 })
    expect(await attemptJoin({ communityId: community.id, username: 'bob', input: { code } })).toEqual({ status: 'joined' })
    expect((await getMembership(community.id, 'bob'))?.role).toBe('member')
    await expect(attemptJoin({ communityId: community.id, username: 'bob', input: { code } })).rejects.toThrow('already_member')
  })

  it('rejects wrong, expired, and maxed-out codes', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Bad', slug: 'bad-code' })
    await expect(attemptJoin({ communityId: community.id, username: 'bob', input: { code: 'NOPE' } })).rejects.toThrow('invalid_invite')
    const code = await mintInvite({ communityId: community.id, actor: 'alice', maxUses: 1, ttlMs: -1 })
    await expect(attemptJoin({ communityId: community.id, username: 'bob', input: { code } })).rejects.toThrow('invalid_invite')
    const good = await mintInvite({ communityId: community.id, actor: 'alice', maxUses: 1 })
    await attemptJoin({ communityId: community.id, username: 'bob', input: { code: good } })
    await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
    await expect(attemptJoin({ communityId: community.id, username: 'carol', input: { code: good } })).rejects.toThrow('invalid_invite')
  })

  it('only lets owner/admin mint and revoke invites', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Perm', slug: 'perm-test' })
    await expect(mintInvite({ communityId: community.id, actor: 'bob' })).rejects.toThrow('forbidden')
    const code = await mintInvite({ communityId: community.id, actor: 'alice' })
    await revokeInvite({ code, actor: 'alice' })
    await expect(attemptJoin({ communityId: community.id, username: 'bob', input: { code } })).rejects.toThrow('invalid_invite')
  })
})

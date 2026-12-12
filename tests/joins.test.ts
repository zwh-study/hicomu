import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { createCommunity, getMembership, addMember } from '../lib/communities'
import {
  attemptJoin,
  decideJoinRequest,
  listJoinRequests,
  mintInvite,
  revokeInvite,
} from '../lib/joins'
import { setJoinPlugin } from '../lib/plugins/host'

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
    const code = await mintInvite({ spaceId: community.id, actor: 'alice', maxUses: 1 })
    expect(await attemptJoin({ spaceId: community.id, username: 'bob', input: { code } })).toEqual({ status: 'joined' })
    expect((await getMembership(community.id, 'bob'))?.role).toBe('member')
    await expect(attemptJoin({ spaceId: community.id, username: 'bob', input: { code } })).rejects.toThrow('already_member')
  })

  it('rejects wrong, expired, and maxed-out codes', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Bad', slug: 'bad-code' })
    await expect(attemptJoin({ spaceId: community.id, username: 'bob', input: { code: 'NOPE' } })).rejects.toThrow('invalid_invite')
    const code = await mintInvite({ spaceId: community.id, actor: 'alice', maxUses: 1, ttlMs: -1 })
    await expect(attemptJoin({ spaceId: community.id, username: 'bob', input: { code } })).rejects.toThrow('invalid_invite')
    const good = await mintInvite({ spaceId: community.id, actor: 'alice', maxUses: 1 })
    await attemptJoin({ spaceId: community.id, username: 'bob', input: { code: good } })
    await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
    await expect(attemptJoin({ spaceId: community.id, username: 'carol', input: { code: good } })).rejects.toThrow('invalid_invite')
  })

  it('only lets owner/admin mint and revoke invites', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Perm', slug: 'perm-test' })
    await expect(mintInvite({ spaceId: community.id, actor: 'bob' })).rejects.toThrow('forbidden')
    const code = await mintInvite({ spaceId: community.id, actor: 'alice' })
    await revokeInvite({ code, actor: 'alice' })
    await expect(attemptJoin({ spaceId: community.id, username: 'bob', input: { code } })).rejects.toThrow('invalid_invite')
  })

  it('open-join admits without a code once the owner switches the join plugin', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Open', slug: 'open-join' })
    await setJoinPlugin(community.id, 'open-join', 'alice')
    expect(await attemptJoin({ spaceId: community.id, username: 'bob', input: {} })).toEqual({ status: 'joined' })
    expect((await getMembership(community.id, 'bob'))?.role).toBe('member')
  })

  it('join-request records one pending application and admits only after approval', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Apply', slug: 'apply-join' })
    await setJoinPlugin(community.id, 'join-request', 'alice')

    expect(
      await attemptJoin({ spaceId: community.id, username: 'bob', input: { message: 'let me in' } }),
    ).toEqual({ status: 'pending' })
    expect(await getMembership(community.id, 'bob')).toBeNull()
    // A second submission is idempotent: still one pending row, first note kept.
    await attemptJoin({ spaceId: community.id, username: 'bob', input: { message: 'again' } })
    let requests = await listJoinRequests(community.id)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ username: 'bob', message: 'let me in', status: 'pending' })

    // A plain member cannot decide; the owner can, and only the approval creates membership.
    await addMember(community.id, 'carol', 'member')
    await expect(
      decideJoinRequest({ spaceId: community.id, requestId: requests[0].id, actor: 'carol', action: 'approve' }),
    ).rejects.toThrow('forbidden')

    const approved = await decideJoinRequest({
      spaceId: community.id,
      requestId: requests[0].id,
      actor: 'alice',
      action: 'approve',
    })
    expect(approved.status).toBe('approved')
    expect((await getMembership(community.id, 'bob'))?.role).toBe('member')
    requests = await listJoinRequests(community.id)
    expect(requests.find((item) => item.id === approved.id)?.status).toBe('approved')
    await expect(
      decideJoinRequest({ spaceId: community.id, requestId: approved.id, actor: 'alice', action: 'reject' }),
    ).rejects.toThrow('request_decided')
  })

  it('rejects a join request without creating membership', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Reject', slug: 'reject-join' })
    await setJoinPlugin(community.id, 'join-request', 'alice')
    await attemptJoin({ spaceId: community.id, username: 'bob', input: {} })
    const [request] = await listJoinRequests(community.id)
    await decideJoinRequest({ spaceId: community.id, requestId: request.id, actor: 'alice', action: 'reject' })
    expect(await getMembership(community.id, 'bob')).toBeNull()
    expect((await listJoinRequests(community.id))[0].status).toBe('rejected')
  })
})

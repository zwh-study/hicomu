import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { signSession } from '../lib/auth'
import { createUser } from '../lib/users'
import {
  MONTHLY_INVITE_LIMIT,
  MONTHLY_INVITE_TTL_MS,
  consumeSiteInvite,
  listSiteInvitesForUser,
  mintUserMonthlyInvite,
  userMonthlyInviteState,
} from '../lib/site-invites'
import { GET as getMyInvites, POST as postMyInvites } from '../app/api/my-invites/route'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-my-invites-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

function req(url: string, init: RequestInit = {}, who?: string): Request {
  return new Request(`http://localhost${url}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      ...(who ? { cookie: `hicomu_session=${encodeURIComponent(signSession(who))}` } : {}),
    },
  })
}

const midMonth = new Date(2026, 11, 15, 12).getTime()

describe('monthly personal invites', () => {
  it('gives each user five codes per calendar month, independently', async () => {
    for (let index = 0; index < MONTHLY_INVITE_LIMIT; index += 1) {
      await mintUserMonthlyInvite({ username: 'alice', now: midMonth })
    }
    await expect(mintUserMonthlyInvite({ username: 'alice', now: midMonth })).rejects.toThrow(
      'monthly_invite_limit',
    )

    const alice = await listSiteInvitesForUser('alice')
    expect(alice).toHaveLength(MONTHLY_INVITE_LIMIT)
    expect(alice.every((invite) => invite.createdBy === 'alice')).toBe(true)
    expect(alice.every((invite) => invite.expiresAt === midMonth + MONTHLY_INVITE_TTL_MS)).toBe(true)
    expect(await userMonthlyInviteState('alice', midMonth)).toMatchObject({
      limit: MONTHLY_INVITE_LIMIT,
      used: MONTHLY_INVITE_LIMIT,
      remaining: 0,
    })

    // Bob has his own fresh quota; Alice's codes are invisible to him.
    expect(await listSiteInvitesForUser('bob')).toEqual([])
    await mintUserMonthlyInvite({ username: 'bob', now: midMonth })
    expect(await listSiteInvitesForUser('bob')).toHaveLength(1)
    expect(await listSiteInvitesForUser('alice')).toHaveLength(MONTHLY_INVITE_LIMIT)

    // A generated code is a normal registration invite.
    expect(await consumeSiteInvite(alice[0].code, midMonth)).toBe(true)

    // The quota resets with the calendar month, but old codes remain in the list.
    const nextMonth = new Date(2027, 0, 5, 12).getTime()
    expect(await userMonthlyInviteState('alice', nextMonth)).toMatchObject({
      used: 0,
      remaining: MONTHLY_INVITE_LIMIT,
    })
    await mintUserMonthlyInvite({ username: 'alice', now: nextMonth })
    expect(await listSiteInvitesForUser('alice')).toHaveLength(MONTHLY_INVITE_LIMIT + 1)
  })

  it('serves only the signed-in user and enforces the quota through the route', async () => {
    for (let index = 0; index < MONTHLY_INVITE_LIMIT; index += 1) {
      await mintUserMonthlyInvite({ username: 'alice', now: Date.now() })
    }

    const anonymous = await getMyInvites(req('/api/my-invites'))
    expect(anonymous.status).toBe(401)

    const aliceGet = await getMyInvites(req('/api/my-invites', {}, 'alice'))
    expect(aliceGet.status).toBe(200)
    const aliceData = (await aliceGet.json()) as {
      invites: { createdBy: string }[]
      state: { remaining: number }
    }
    expect(aliceData.invites).toHaveLength(MONTHLY_INVITE_LIMIT)
    expect(aliceData.invites.every((invite) => invite.createdBy === 'alice')).toBe(true)
    expect(aliceData.state.remaining).toBe(0)

    const denied = await postMyInvites(req('/api/my-invites', { method: 'POST' }, 'alice'))
    expect(denied.status).toBe(409)

    const bobPost = await postMyInvites(req('/api/my-invites', { method: 'POST' }, 'bob'))
    expect(bobPost.status).toBe(201)
    const bobData = (await bobPost.json()) as {
      invite: { code: string; createdBy: string }
      state: { remaining: number }
    }
    expect(bobData.invite).toMatchObject({ createdBy: 'bob' })
    expect(bobData.invite.code).toMatch(/^[A-Z0-9]{10}$/)
    expect(bobData.state.remaining).toBe(MONTHLY_INVITE_LIMIT - 1)
  })
})

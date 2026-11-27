import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { POST as register } from '../app/api/auth/register/route'
import { POST as login } from '../app/api/auth/login/route'
import { GET as me } from '../app/api/auth/me/route'
import { GET as listCommunities, POST as createCommunityRoute } from '../app/api/communities/route'
import { POST as leave } from '../app/api/communities/[id]/leave/route'
import { GET as getInvites, POST as mintInviteRoute } from '../app/api/communities/[id]/invites/route'
import { addMember, createCommunity } from '../lib/communities'
import { signSession } from '../lib/auth'
import { mintSiteInvite } from '../lib/site-invites'
import { createUser } from '../lib/users'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-routes-'))
  process.env.HICOMU_DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

function req(url: string, init?: RequestInit): Request {
  return new Request(`http://localhost${url}`, init)
}

function cookieFor(username: string): string {
  return `hicomu_session=${encodeURIComponent(signSession(username))}`
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

function post(url: string, body: string, cookie?: string): Request {
  return req(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body,
  })
}

describe('auth and community routes', () => {
  it('registers with a site invite, logs in, and creates a community', async () => {
    const code = await mintSiteInvite({ createdBy: 'cli' })
    const registerRes = await register(
      req('/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'password123', displayName: 'Alice', invite: code }),
      }),
    )
    expect(registerRes.status).toBe(201)
    const cookie = registerRes.headers.get('set-cookie')!
    const loginRes = await login(
      req('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'password123' }),
      }),
    )
    expect(loginRes.status).toBe(200)
    const authCookie = cookie.split(';')[0]
    const createRes = await createCommunityRoute(
      req('/api/communities', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: authCookie },
        body: JSON.stringify({ name: 'Test', slug: 'test-route' }),
      }),
    )
    expect(createRes.status).toBe(201)
    const listRes = await listCommunities(req('/api/communities', { headers: { cookie: authCookie } }))
    expect(listRes.status).toBe(200)
    const body = await listRes.json()
    expect(body.communities[0].slug).toBe('test-route')
  })
})

describe('route hardening', () => {
  it('returns 404 (not 500) when leaving with a non-UUID id', async () => {
    await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
    const res = await leave(post('/api/communities/not-a-uuid/leave', '{}', cookieFor('alice')), ctx('not-a-uuid'))
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('not_found')
  })

  it('returns 404 for invite reads/POST with a non-UUID id', async () => {
    await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
    const getRes = await getInvites(req('/x', { headers: { cookie: cookieFor('alice') } }), ctx('not-a-uuid'))
    expect(getRes.status).toBe(404)
    const postRes = await mintInviteRoute(post('/x', '{}', cookieFor('alice')), ctx('not-a-uuid'))
    expect(postRes.status).toBe(404)
  })

  it('does not burn the invite when the username is taken', async () => {
    await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
    const code = await mintSiteInvite({ createdBy: 'cli', maxUses: 1 })
    const dup = await register(post('/api/auth/register', JSON.stringify({ username: 'alice', password: 'password123', invite: code })))
    expect(dup.status).toBe(409)
    expect((await dup.json()).error).toBe('username_taken')
    // The single-use invite still works, proving it was not consumed.
    const ok = await register(post('/api/auth/register', JSON.stringify({ username: 'bob', password: 'password123', invite: code })))
    expect(ok.status).toBe(201)
  })

  it('does not burn the invite on a weak password or bad username', async () => {
    const code = await mintSiteInvite({ createdBy: 'cli', maxUses: 1 })
    const weak = await register(post('/api/auth/register', JSON.stringify({ username: 'bob', password: 'short', invite: code })))
    expect(weak.status).toBe(400)
    expect((await weak.json()).error).toBe('invalid_input')
    const bad = await register(post('/api/auth/register', JSON.stringify({ username: 'BAD NAME', password: 'password123', invite: code })))
    expect(bad.status).toBe(400)
    // Still usable after both rejections.
    const ok = await register(post('/api/auth/register', JSON.stringify({ username: 'bob', password: 'password123', invite: code })))
    expect(ok.status).toBe(201)
  })

  it('treats an undecodable session cookie as unauthenticated (401, not 500)', async () => {
    const res = await me(req('/api/auth/me', { headers: { cookie: 'hicomu_session=%ZZ' } }))
    expect(res.status).toBe(401)
    expect((await res.json()).error).toBe('unauthorized')
  })

  it('rejects a JSON null body on register, login, and community create', async () => {
    const reg = await register(post('/api/auth/register', 'null'))
    expect(reg.status).toBe(400)
    expect((await reg.json()).error).toBe('invalid_input')
    const log = await login(post('/api/auth/login', 'null'))
    expect(log.status).toBe(400)
    await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
    const create = await createCommunityRoute(post('/api/communities', 'null', cookieFor('alice')))
    expect(create.status).toBe(400)
    expect((await create.json()).error).toBe('invalid_input')
  })

  it('hides a private community from non-members (404) but forbids plain members (403)', async () => {
    await createUser({ username: 'ownerx', password: 'password123', displayName: 'O', avatarColor: '#3b82f6' })
    await createUser({ username: 'memberx', password: 'password123', displayName: 'M', avatarColor: '#3b82f6' })
    // A real logged-in user who is *not* a member of the community.
    await createUser({ username: 'stranger', password: 'password123', displayName: 'S', avatarColor: '#3b82f6' })
    const community = await createCommunity({ owner: 'ownerx', name: 'Secret', slug: 'secret-route' })
    await addMember(community.id, 'memberx')

    const outsider = await getInvites(req('/x', { headers: { cookie: cookieFor('stranger') } }), ctx(community.id))
    expect(outsider.status).toBe(404)
    expect((await outsider.json()).error).toBe('not_found')

    const member = await getInvites(req('/x', { headers: { cookie: cookieFor('memberx') } }), ctx(community.id))
    expect(member.status).toBe(403)
    expect((await member.json()).error).toBe('forbidden')
  })
})

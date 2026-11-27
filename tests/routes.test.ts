import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { POST as register } from '../app/api/auth/register/route'
import { POST as login } from '../app/api/auth/login/route'
import { GET as listCommunities, POST as createCommunityRoute } from '../app/api/communities/route'
import { mintSiteInvite } from '../lib/site-invites'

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

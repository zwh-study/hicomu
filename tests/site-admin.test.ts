import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { signSession } from '../lib/auth'
import { createAdminUser, createUser, loadUsers, saveUsers } from '../lib/users'
import type { SiteInvite } from '../lib/types'
import {
  GET as listSiteInvitesRoute,
  POST as mintSiteInviteRoute,
} from '../app/api/site-invites/route'
import { GET as listAdminsRoute, PATCH as patchAdminRoute } from '../app/api/site/admins/route'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-site-admin-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'owner', password: 'password123', displayName: '站长', avatarColor: '#3b82f6' })
  await createAdminUser({ username: 'admin', password: 'password123', displayName: '管理员', avatarColor: '#22c55e' })
  await createUser({ username: 'member', password: 'password123', displayName: '成员', avatarColor: '#f59e0b' })
  const users = await loadUsers()
  users.find((user) => user.username === 'owner')!.siteRole = 'owner'
  await saveUsers(users)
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

function withCookie(cookie: string, init: RequestInit = {}): RequestInit {
  return { ...init, headers: { ...(init.headers ?? {}), cookie } }
}

describe('site invite codes', () => {
  it('lets the owner and admins mint, but not ordinary members', async () => {
    const memberGet = await listSiteInvitesRoute(
      req('/api/site-invites', withCookie(cookieFor('member'))),
    )
    expect(memberGet.status).toBe(403)

    const adminGet = await listSiteInvitesRoute(
      req('/api/site-invites', withCookie(cookieFor('admin'))),
    )
    expect(adminGet.status).toBe(200)

    const memberPost = await mintSiteInviteRoute(
      req('/api/site-invites', withCookie(cookieFor('member'), { method: 'POST' })),
    )
    expect(memberPost.status).toBe(403)

    const adminPost = await mintSiteInviteRoute(
      req(
        '/api/site-invites',
        withCookie(cookieFor('admin'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        }),
      ),
    )
    expect(adminPost.status).toBe(201)
    const minted = (await adminPost.json()) as { code: string; invites: SiteInvite[] }
    expect(minted.code).toMatch(/^[A-Z0-9]{10}$/)
    expect(minted.invites.find((invite) => invite.code === minted.code)).toMatchObject({
      createdBy: 'admin',
      maxUses: 1,
      uses: 0,
    })

    const ownerPost = await mintSiteInviteRoute(
      req(
        '/api/site-invites',
        withCookie(cookieFor('owner'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ maxUses: 3, ttlDays: 2 }),
        }),
      ),
    )
    expect(ownerPost.status).toBe(201)
    const custom = (await ownerPost.json()) as { code: string; invites: SiteInvite[] }
    expect(custom.invites.find((invite) => invite.code === custom.code)).toMatchObject({
      createdBy: 'owner',
      maxUses: 3,
      uses: 0,
    })
  })

  it('rejects malformed limits', async () => {
    const res = await mintSiteInviteRoute(
      req(
        '/api/site-invites',
        withCookie(cookieFor('owner'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ maxUses: 0 }),
        }),
      ),
    )
    expect(res.status).toBe(400)
  })
})

describe('site admins', () => {
  it('lets only the owner promote and demote admins', async () => {
    const memberGet = await listAdminsRoute(req('/api/site/admins', withCookie(cookieFor('member'))))
    expect(memberGet.status).toBe(403)

    const adminGet = await listAdminsRoute(req('/api/site/admins', withCookie(cookieFor('admin'))))
    expect(adminGet.status).toBe(200)
    const listed = (await adminGet.json()) as { admins: { username: string; siteRole: string }[] }
    expect(listed.admins.map((admin) => admin.username).sort()).toEqual(['admin', 'owner'])

    const adminPatch = await patchAdminRoute(
      req(
        '/api/site/admins',
        withCookie(cookieFor('admin'), {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ username: 'member', role: 'admin' }),
        }),
      ),
    )
    expect(adminPatch.status).toBe(403)

    const promote = await patchAdminRoute(
      req(
        '/api/site/admins',
        withCookie(cookieFor('owner'), {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ username: 'member', role: 'admin' }),
        }),
      ),
    )
    expect(promote.status).toBe(200)
    expect((await loadUsers()).find((user) => user.username === 'member')!.siteRole).toBe('admin')

    const demote = await patchAdminRoute(
      req(
        '/api/site/admins',
        withCookie(cookieFor('owner'), {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ username: 'member', role: 'user' }),
        }),
      ),
    )
    expect(demote.status).toBe(200)
    expect((await loadUsers()).find((user) => user.username === 'member')!.siteRole).toBe('user')
  })

  it('never changes the owner role and reports unknown users', async () => {
    const ownerChange = await patchAdminRoute(
      req(
        '/api/site/admins',
        withCookie(cookieFor('owner'), {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ username: 'owner', role: 'user' }),
        }),
      ),
    )
    expect(ownerChange.status).toBe(403)
    expect((await loadUsers()).find((user) => user.username === 'owner')!.siteRole).toBe('owner')

    const unknown = await patchAdminRoute(
      req(
        '/api/site/admins',
        withCookie(cookieFor('owner'), {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ username: 'ghost', role: 'admin' }),
        }),
      ),
    )
    expect(unknown.status).toBe(404)
  })
})

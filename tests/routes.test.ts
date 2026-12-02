import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { POST as register } from '../app/api/auth/register/route'
import { POST as login } from '../app/api/auth/login/route'
import { POST as loginForm } from '../app/api/auth/login/form/route'
import { GET as me, PATCH as patchMe } from '../app/api/auth/me/route'
import { GET as listCommunities, POST as createCommunityRoute } from '../app/api/communities/route'
import { POST as leave } from '../app/api/communities/[id]/leave/route'
import { GET as getInvites, POST as mintInviteRoute } from '../app/api/communities/[id]/invites/route'
import { addMember, createCommunity, leaveCommunity } from '../lib/communities'
import { signSession } from '../lib/auth'
import { mintSiteInvite } from '../lib/site-invites'
import { createUser, createAdminUser } from '../lib/users'
import { POST as createFeedPost, GET as listFeed } from '../app/api/communities/[id]/content/[plugin]/route'
import { POST as sendChat, GET as listChat } from '../app/api/communities/[id]/chat/route'
import { POST as sendDirect, GET as listThreadsRoute } from '../app/api/dm/route'
import { POST as createDirect } from '../app/api/dm/create/route'
import { POST as uploadDMMedia } from '../app/api/dm-media/[threadId]/route'
import { GET as readDMMediaRoute } from '../app/api/dm-media/[threadId]/[file]/route'
import { GET as listDirect, POST as sendInThread } from '../app/api/dm/[threadId]/route'
import { GET as listContactsRoute } from '../app/api/contacts/route'
import { GET as listFriendsRoute, POST as addFriendRoute } from '../app/api/friends/route'
import { GET as getPrefsRoute, PATCH as patchPrefs } from '../app/api/prefs/route'
import { POST as setCurrentCommunity } from '../app/api/prefs/current-community/route'
import { POST as unmask } from '../app/api/admin/unmask/route'
import { GET as readMediaRoute } from '../app/api/media/[spaceId]/[file]/route'
import { GET as getCommunityRoute, PATCH as patchCommunity } from '../app/api/communities/[id]/route'
import { GET as listMembersRoute } from '../app/api/communities/[id]/members/route'
import { PATCH as patchMember } from '../app/api/communities/[id]/members/[username]/route'
import { GET as listPluginsRoute, PATCH as patchPlugins } from '../app/api/communities/[id]/plugins/route'
import { PATCH as patchContent, DELETE as deleteContent } from '../app/api/communities/[id]/content/[plugin]/[contentId]/route'
import { POST as uploadMedia } from '../app/api/communities/[id]/media/route'
import { POST as uploadAvatar, DELETE as deleteAvatar } from '../app/api/avatars/route'
import { GET as readAvatarRoute } from '../app/api/avatars/[file]/route'
import { GET as listReportsRoute, POST as createReportRoute, PATCH as resolveReportRoute } from '../app/api/communities/[id]/reports/route'
import { mintInvite } from '../lib/joins'
import { listSiteAudit } from '../lib/audit'
import { saveMedia } from '../lib/media'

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

    // 用户名 (displayName) also works as a login identifier.
    const displayLogin = await login(
      req('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'Alice', password: 'password123' }),
      }),
    )
    expect(displayLogin.status).toBe(200)

    // The server-side form fallback (used when the phone never hydrates React).
    const formLogin = await loginForm(
      req('/api/auth/login/form', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: 'alice', password: 'password123' }).toString(),
      }),
    )
    expect(formLogin.status).toBe(303)
    expect(formLogin.headers.get('location')).toBe('/communities')
    expect(formLogin.headers.get('set-cookie')).toContain('hicomu_session=')

    const formFailure = await loginForm(
      req('/api/auth/login/form', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: 'alice', password: 'wrongpass' }).toString(),
      }),
    )
    expect(formFailure.status).toBe(303)
    // Relative on purpose: an absolute URL built from request.url points at the server's
    // localhost, which is the phone itself when the site is reached over the LAN.
    expect(formFailure.headers.get('location')).toBe('/login?error=invalid_credentials&u=alice')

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

  it('does not burn the invite on a non-string displayName', async () => {
    const code = await mintSiteInvite({ createdBy: 'cli', maxUses: 1 })
    const bad = await register(post('/api/auth/register', JSON.stringify({ username: 'bob', password: 'password123', displayName: 123, invite: code })))
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('invalid_input')
    // The single-use invite is still usable after the rejection.
    const ok = await register(post('/api/auth/register', JSON.stringify({ username: 'bob', password: 'password123', invite: code })))
    expect(ok.status).toBe(201)
  })

  it('rejects a non-string community name without writing anything', async () => {
    const cookie = await registerAndLogin('carol')
    const bad = await createCommunityRoute(
      post('/api/communities', JSON.stringify({ name: {}, slug: 'bad-name-route' }), cookie),
    )
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('invalid_input')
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

async function registerAndLogin(username: string): Promise<string> {
  const code = await mintSiteInvite({ createdBy: 'cli' })
  const res = await register(
    req('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password: 'password123', displayName: username, invite: code }),
    }),
  )
  return res.headers.get('set-cookie')!.split(';')[0]
}

async function makeCommunityWithMember(owner: string, member: string, slug: string) {
  const ownerCookie = await registerAndLogin(owner)
  const memberCookie = await registerAndLogin(member)
  const res = await createCommunityRoute(
    req('/api/communities', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: ownerCookie },
      body: JSON.stringify({ name: 'Comm', slug }),
    }),
  )
  const community = (await res.json()).community
  const invite = await mintInvite({ spaceId: community.id, actor: owner })
  await (await import('../app/api/communities/[id]/join/route')).POST(
    req(`/api/communities/${community.id}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: memberCookie },
      body: JSON.stringify({ code: invite }),
    }),
    ctx(community.id),
  )
  return { community, ownerCookie, memberCookie }
}

const contentCtx = (id: string, plugin: string) => ({ params: Promise.resolve({ id, plugin }) })
const itemCtx = (id: string, plugin: string, contentId: string) => ({ params: Promise.resolve({ id, plugin, contentId }) })

describe('content, chat, dm, media APIs', () => {
  it('creates an anonymous feed post and hides the author from other members', async () => {
    const aliceCookie = await registerAndLogin('alice2')
    const bobCookie = await registerAndLogin('bob2')
    const createRes = await createCommunityRoute(
      req('/api/communities', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ name: 'Anon', slug: 'anon-route' }),
      }),
    )
    const community = (await createRes.json()).community
    const invite = await mintInvite({ spaceId: community.id, actor: 'alice2' })
    await (await import('../app/api/communities/[id]/join/route')).POST(
      req(`/api/communities/${community.id}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: bobCookie },
        body: JSON.stringify({ code: invite }),
      }),
      ctx(community.id),
    )
    const postRes = await createFeedPost(
      req(`/api/communities/${community.id}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: bobCookie },
        body: JSON.stringify({ body: '匿名', anonymous: true }),
      }),
      contentCtx(community.id, 'feed'),
    )
    expect(postRes.status).toBe(201)
    const listRes = await listFeed(
      req(`/api/communities/${community.id}/content/feed`, { headers: { cookie: aliceCookie } }),
      contentCtx(community.id, 'feed'),
    )
    const list = await listRes.json()
    expect(list.items[0].authorUsername).toBeNull()
  })

  it('rejects a JSON null join body with 400 instead of 500', async () => {
    const cookie = await registerAndLogin('dave')
    const createRes = await createCommunityRoute(
      req('/api/communities', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ name: 'JoinNull', slug: 'join-null-route' }),
      }),
    )
    const community = (await createRes.json()).community
    const join = await (await import('../app/api/communities/[id]/join/route')).POST(
      post(`/api/communities/${community.id}/join`, 'null', cookie),
      ctx(community.id),
    )
    expect(join.status).toBe(400)
    expect((await join.json()).error).toBe('invalid_input')
  })

  it('sends and lists chat and DMs for members', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice3', 'bob3', 'chat-route')
    const chatRes = await sendChat(
      req(`/api/communities/${community.id}/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ body: 'hi' }),
      }),
      ctx(community.id),
    )
    expect(chatRes.status).toBe(201)
    const listRes = await listChat(req(`/api/communities/${community.id}/chat`, { headers: { cookie: memberCookie } }), ctx(community.id))
    expect((await listRes.json()).messages[0].body).toBe('hi')
    const dmRes = await sendDirect(
      req('/api/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ to: 'bob3', body: 'hello', originSpaceId: community.id }),
      }),
    )
    expect(dmRes.status).toBe(201)
    const threads = await (await listThreadsRoute(req('/api/dm', { headers: { cookie: memberCookie } }))).json()
    const threadId = threads.threads[0].id
    const messages = await (
      await listDirect(req(`/api/dm/${threadId}`, { headers: { cookie: memberCookie } }), { params: Promise.resolve({ threadId }) })
    ).json()
    expect(messages.messages[0].body).toBe('hello')
  })

  it('opens a DM thread without a first message', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice6', 'bob6', 'dm-open-route')
    const res = await createDirect(
      req('/api/dm/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ to: 'bob6', originSpaceId: community.id }),
      }),
    )
    expect(res.status).toBe(201)
    const opened = (await res.json()) as { threadId?: unknown }
    expect(typeof opened.threadId).toBe('string')

    const threads = await (await listThreadsRoute(req('/api/dm', { headers: { cookie: memberCookie } }))).json()
    expect(threads.threads.map((thread: { id: string }) => thread.id)).toContain(opened.threadId)
    const messages = await (
      await listDirect(
        req(`/api/dm/${opened.threadId as string}`, { headers: { cookie: memberCookie } }),
        { params: Promise.resolve({ threadId: opened.threadId as string }) },
      )
    ).json()
    expect(messages.messages).toEqual([])
  })

  it('keeps DM media readable only by the two participants', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice7', 'bob7', 'dm-media-route')
    const opened = await createDirect(
      req('/api/dm/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ to: 'bob7', originSpaceId: community.id }),
      }),
    )
    const { threadId } = (await opened.json()) as { threadId: string }

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const form = new FormData()
    form.set('file', new File([png], 'x.png', { type: 'image/png' }))
    const upload = await uploadDMMedia(
      req(`/api/dm-media/${threadId}`, { method: 'POST', headers: { cookie: ownerCookie }, body: form }),
      { params: Promise.resolve({ threadId }) },
    )
    expect(upload.status).toBe(201)
    const saved = (await upload.json()) as { url: string }
    expect(saved.url.startsWith(`/api/dm-media/${threadId}/`)).toBe(true)
    const file = saved.url.split('/').pop() as string
    const mediaCtx = { params: Promise.resolve({ threadId, file }) }

    const asOwner = await readDMMediaRoute(req(saved.url, { headers: { cookie: ownerCookie } }), mediaCtx)
    expect(asOwner.status).toBe(200)
    expect(asOwner.headers.get('content-type')).toBe('image/png')
    const asPeer = await readDMMediaRoute(req(saved.url, { headers: { cookie: memberCookie } }), mediaCtx)
    expect(asPeer.status).toBe(200)

    await registerAndLogin('eve7')
    const outsiderCookie = cookieFor('eve7')
    const asOutsider = await readDMMediaRoute(req(saved.url, { headers: { cookie: outsiderCookie } }), mediaCtx)
    expect(asOutsider.status).toBe(404)
    const anon = await readDMMediaRoute(req(saved.url), mediaCtx)
    expect(anon.status).toBe(404)

    const outsiderForm = new FormData()
    outsiderForm.set('file', new File([png], 'x.png', { type: 'image/png' }))
    const outsiderUpload = await uploadDMMedia(
      req(`/api/dm-media/${threadId}`, { method: 'POST', headers: { cookie: outsiderCookie }, body: outsiderForm }),
      { params: Promise.resolve({ threadId }) },
    )
    expect(outsiderUpload.status).toBe(403)
  })

  it('adds private friends and keeps them after leaving the community', async () => {
    const { community, ownerCookie } = await makeCommunityWithMember('alice13', 'bob13', 'friends-route')
    await registerAndLogin('eve13')
    const eveCookie = cookieFor('eve13')

    const added = await addFriendRoute(post('/api/friends', JSON.stringify({ username: 'bob13' }), ownerCookie))
    expect(added.status).toBe(200)
    const listed = await (await listFriendsRoute(req('/api/friends', { headers: { cookie: ownerCookie } }))).json()
    expect(listed.friends.map((friend: { username: string }) => friend.username)).toContain('bob13')

    // The relation lives in dm-relations.json, not in the membership table.
    await leaveCommunity(community.id, 'bob13')
    const afterLeave = await (await listFriendsRoute(req('/api/friends', { headers: { cookie: ownerCookie } }))).json()
    expect(afterLeave.friends.map((friend: { username: string }) => friend.username)).toContain('bob13')

    const outsider = await addFriendRoute(post('/api/friends', JSON.stringify({ username: 'alice13' }), eveCookie))
    expect(outsider.status).toBe(403)
    const self = await addFriendRoute(post('/api/friends', JSON.stringify({ username: 'alice13' }), ownerCookie))
    expect(self.status).toBe(400)
  })

  it('serves public-community media to guests', async () => {
    const ownerCookie = await registerAndLogin('alice14')
    const created = await createCommunityRoute(
      req('/api/communities', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ name: 'Public', slug: 'public-media-route', visibility: 'public' }),
      }),
    )
    const community = (await created.json()).community
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const saved = await saveMedia({ spaceId: community.id, uploader: 'alice14', bytes: png, mime: 'image/png' })
    const file = saved.url.split('/').pop()!
    const mediaCtx = { params: Promise.resolve({ spaceId: community.id, file }) }

    const anon = await readMediaRoute(req(saved.url), mediaCtx)
    expect(anon.status).toBe(200)
    expect(anon.headers.get('content-type')).toBe('image/png')
    expect(anon.headers.get('cache-control')).toContain('public')
  })

  it('uploads an avatar, edits the profile, and serves the image globally', async () => {
    const cookie = await registerAndLogin('avatar1')
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const form = new FormData()
    form.set('file', new File([png], 'a.png', { type: 'image/png' }))
    const uploaded = await uploadAvatar(
      req('/api/avatars', { method: 'POST', headers: { cookie }, body: form }),
    )
    expect(uploaded.status).toBe(201)
    const { url } = (await uploaded.json()) as { url: string }
    expect(url).toMatch(/^\/api\/avatars\/[a-f0-9-]+\.png$/)

    // Avatars are displayed next to public content, so the read is guest-readable.
    const file = url.split('/').pop() as string
    const anon = await readAvatarRoute(req(url), { params: Promise.resolve({ file }) })
    expect(anon.status).toBe(200)
    expect(anon.headers.get('content-type')).toBe('image/png')

    const meAfterUpload = await (await me(req('/api/auth/me', { headers: { cookie } }))).json()
    expect(meAfterUpload.user.avatarImage).toBe(url)

    const patched = await patchMe(
      req('/api/auth/me', {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: 'New Name', avatarColor: '#112233' }),
      }),
    )
    expect(patched.status).toBe(200)
    const patchedBody = (await patched.json()) as { user: { displayName: string; avatarColor: string } }
    expect(patchedBody.user.displayName).toBe('New Name')
    expect(patchedBody.user.avatarColor).toBe('#112233')

    const removed = await deleteAvatar(req('/api/avatars', { method: 'DELETE', headers: { cookie } }))
    expect(removed.status).toBe(200)
    const meAfterRemove = await (await me(req('/api/auth/me', { headers: { cookie } }))).json()
    expect(meAfterRemove.user.avatarImage).toBeNull()
  })

  it('stores a community avatar only from its own media scope', async () => {
    const { community, ownerCookie } = await makeCommunityWithMember('alice15', 'bob15', 'community-avatar-route')
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const saved = await saveMedia({ spaceId: community.id, uploader: 'alice15', bytes: png, mime: 'image/png' })

    const patched = await patchCommunity(
      req(`/api/communities/${community.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ avatarImage: saved.url }),
      }),
      ctx(community.id),
    )
    expect(patched.status).toBe(200)
    expect((await patched.json()).community.avatarImage).toBe(saved.url)

    const foreign = await patchCommunity(
      req(`/api/communities/${community.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ avatarImage: '/api/media/11111111-2222-3333-4444-555555555555/x.png' }),
      }),
      ctx(community.id),
    )
    expect(foreign.status).toBe(400)

    const cleared = await patchCommunity(
      req(`/api/communities/${community.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ avatarImage: null }),
      }),
      ctx(community.id),
    )
    expect(cleared.status).toBe(200)
    expect((await cleared.json()).community.avatarImage).toBeNull()
  })

  it('binds the DM sender to the session user, not the body `from`', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice4', 'bob4', 'dm-bind-route')
    const res = await sendDirect(
      req('/api/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ from: 'alice4', to: 'alice4', body: 'spoof' }),
      }),
    )
    // `from` is bob4, so addressing alice4 is legal and `cannot_dm_self` is not triggered.
    expect(res.status).toBe(201)
    const threads = await (await listThreadsRoute(req('/api/dm', { headers: { cookie: ownerCookie } }))).json()
    const threadId = threads.threads[0].id
    const messages = await (
      await listDirect(req(`/api/dm/${threadId}`, { headers: { cookie: ownerCookie } }), { params: Promise.resolve({ threadId }) })
    ).json()
    expect(messages.messages[0].from).toBe('bob4')
    expect(community.visibility).toBe('private')
  })

  it('maps DM errors to 4xx (empty, self, unknown user, not allowed)', async () => {
    await registerAndLogin('alice5')
    const cookie = await registerAndLogin('bob5')
    const empty = await sendDirect(
      req('/api/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ to: 'alice5', body: '   ' }),
      }),
    )
    expect(empty.status).toBe(400)
    const self = await sendDirect(
      req('/api/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ to: 'bob5', body: 'x' }),
      }),
    )
    expect(self.status).toBe(400)
    const missing = await sendDirect(
      req('/api/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ to: 'nobody', body: 'x' }),
      }),
    )
    expect(missing.status).toBe(404)
    const notAllowed = await sendDirect(
      req('/api/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ to: 'alice5', body: 'x' }),
      }),
    )
    expect(notAllowed.status).toBe(403)
  })

  it('rejects a non-member from posting content on a private community with 404', async () => {
    const ownerCookie = await registerAndLogin('alice6')
    const outsiderCookie = await registerAndLogin('bob6')
    const createRes = await createCommunityRoute(
      req('/api/communities', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ name: 'Priv', slug: 'private-route' }),
      }),
    )
    const community = (await createRes.json()).community
    const res = await createFeedPost(
      req(`/api/communities/${community.id}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: outsiderCookie },
        body: JSON.stringify({ body: 'nope' }),
      }),
      contentCtx(community.id, 'feed'),
    )
    expect(res.status).toBe(404)
  })

  it('maps content and plugin errors to 4xx and hides plugin-disabled routes as 404', async () => {
    const { community, memberCookie } = await makeCommunityWithMember('alice7', 'bob7', 'errors-route')
    const tooLong = await createFeedPost(
      req(`/api/communities/${community.id}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'x'.repeat(100_001) }),
      }),
      contentCtx(community.id, 'feed'),
    )
    expect(tooLong.status).toBe(400)
    expect((await tooLong.json()).error).toBe('content_too_long')
    const anonChat = await createFeedPost(
      req(`/api/communities/${community.id}/content/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'x', anonymous: true }),
      }),
      contentCtx(community.id, 'chat'),
    )
    expect(anonChat.status).toBe(400)
    expect((await anonChat.json()).error).toBe('anonymous_not_supported')
    const disabled = await listFeed(
      req(`/api/communities/${community.id}/content/ghost`, { headers: { cookie: memberCookie } }),
      contentCtx(community.id, 'ghost'),
    )
    expect(disabled.status).toBe(404)
  })

  it('edits and hides content, forbidding a non-author from editing', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice8', 'bob8', 'edit-route')
    const postRes = await createFeedPost(
      req(`/api/communities/${community.id}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'original' }),
      }),
      contentCtx(community.id, 'feed'),
    )
    const item = (await postRes.json()).item
    const editByOther = await patchContent(
      req(`/api/communities/${community.id}/content/feed/${item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ body: 'hijack' }),
      }),
      itemCtx(community.id, 'feed', item.id),
    )
    expect(editByOther.status).toBe(403)
    const editRes = await patchContent(
      req(`/api/communities/${community.id}/content/feed/${item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'edited' }),
      }),
      itemCtx(community.id, 'feed', item.id),
    )
    expect((await editRes.json()).item.body).toBe('edited')
    const hideRes = await deleteContent(
      req(`/api/communities/${community.id}/content/feed/${item.id}`, { method: 'DELETE', headers: { cookie: memberCookie } }),
      itemCtx(community.id, 'feed', item.id),
    )
    expect(hideRes.status).toBe(200)
    // The hide event is persisted on the record (moderators still see it, by design).
    const { loadContent } = await import('../lib/content')
    const stored = (await loadContent(community.id, 'feed')).find((entry) => entry.id === item.id)
    expect(stored?.hiddenAt).not.toBeNull()
  })

  it('serves media with a sniffed content-type and nosniff, gated on membership', async () => {
    const { community, memberCookie } = await makeCommunityWithMember('alice9', 'bob9', 'media-route')
    await registerAndLogin('outsider9')
    const outsiderCookie = cookieFor('outsider9')
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const saved = await saveMedia({ spaceId: community.id, uploader: 'bob9', bytes: png, mime: 'image/png' })
    const file = saved.url.split('/').pop()!
    const mediaCtx = { params: Promise.resolve({ spaceId: community.id, file }) }
    const asMember = await readMediaRoute(req(saved.url, { headers: { cookie: memberCookie } }), mediaCtx)
    expect(asMember.status).toBe(200)
    expect(asMember.headers.get('content-type')).toBe('image/png')
    expect(asMember.headers.get('x-content-type-options')).toBe('nosniff')
    const asOutsider = await readMediaRoute(req(saved.url, { headers: { cookie: outsiderCookie } }), mediaCtx)
    expect(asOutsider.status).toBe(404)
    const anon = await readMediaRoute(req(saved.url), mediaCtx)
    expect(anon.status).toBe(404)
  })

  it('rejects an unsupported media type on upload with 400', async () => {
    const { community, memberCookie } = await makeCommunityWithMember('alice10', 'bob10', 'upload-route')
    const form = new FormData()
    form.set('file', new File([new Uint8Array([1, 2, 3])], 'evil.svg', { type: 'image/svg+xml' }))
    const res = await uploadMedia(
      req(`/api/communities/${community.id}/media`, { method: 'POST', headers: { cookie: memberCookie }, body: form }),
      ctx(community.id),
    )
    expect(res.status).toBe(400)
  })

  it('GET community hides private communities (404) and returns the manifest to members', async () => {
    const { community, memberCookie } = await makeCommunityWithMember('alice11', 'bob11', 'get-route')
    await registerAndLogin('outsider11')
    const outsider = await getCommunityRoute(req('/x', { headers: { cookie: cookieFor('outsider11') } }), ctx(community.id))
    expect(outsider.status).toBe(404)
    const member = await getCommunityRoute(req('/x', { headers: { cookie: memberCookie } }), ctx(community.id))
    const body = await member.json()
    expect(body.access).toBe('member')
    expect(body.manifest).not.toBeNull()
  })

  it('PATCH community is owner/admin/builder only and saves the name', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice12', 'bob12', 'patch-route')
    const forbidden = await patchCommunity(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: memberCookie }, body: JSON.stringify({ name: 'Nope' }) }),
      ctx(community.id),
    )
    expect(forbidden.status).toBe(403)
    const ok = await patchCommunity(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: ownerCookie }, body: JSON.stringify({ name: 'Renamed' }) }),
      ctx(community.id),
    )
    expect((await ok.json()).community.name).toBe('Renamed')
  })

  it('lists members only to members and changes roles only for owner/admin', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice13', 'bob13', 'members-route')
    await registerAndLogin('outsider13')
    const outsider = await listMembersRoute(req('/x', { headers: { cookie: cookieFor('outsider13') } }), ctx(community.id))
    expect(outsider.status).toBe(404)
    const list = await (await listMembersRoute(req('/x', { headers: { cookie: memberCookie } }), ctx(community.id))).json()
    expect(list.members.some((m: { username: string }) => m.username === 'alice13')).toBe(true)
    const selfPromote = await patchMember(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: memberCookie }, body: JSON.stringify({ role: 'admin' }) }),
      { params: Promise.resolve({ id: community.id, username: 'bob13' }) },
    )
    expect(selfPromote.status).toBe(403)
    const promote = await patchMember(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: ownerCookie }, body: JSON.stringify({ role: 'builder' }) }),
      { params: Promise.resolve({ id: community.id, username: 'bob13' }) },
    )
    expect(promote.status).toBe(200)
    const changeOwner = await patchMember(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: ownerCookie }, body: JSON.stringify({ role: 'member' }) }),
      { params: Promise.resolve({ id: community.id, username: 'alice13' }) },
    )
    expect(changeOwner.status).toBe(409)
  })

  it('lists plugins to members and prevents disabling a core plugin', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice14', 'bob14', 'plugins-route')
    const list = await (await listPluginsRoute(req('/x', { headers: { cookie: memberCookie } }), ctx(community.id))).json()
    expect(list.plugins.length).toBeGreaterThan(0)
    const disableCore = await patchPlugins(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: ownerCookie }, body: JSON.stringify({ pluginId: 'chat', enabled: false }) }),
      ctx(community.id),
    )
    expect(disableCore.status).toBe(409)
    const disableFeed = await patchPlugins(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: ownerCookie }, body: JSON.stringify({ pluginId: 'feed', enabled: false }) }),
      ctx(community.id),
    )
    expect(disableFeed.status).toBe(200)
  })

  it('creates, lists, and resolves reports for moderators', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice15', 'bob15', 'reports-route')
    const postRes = await createFeedPost(
      req(`/api/communities/${community.id}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ body: 'reported' }),
      }),
      contentCtx(community.id, 'feed'),
    )
    const item = (await postRes.json()).item
    const reportRes = await createReportRoute(
      req(`/api/communities/${community.id}/reports`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ pluginId: 'feed', contentId: item.id, reason: 'spam' }),
      }),
      ctx(community.id),
    )
    expect(reportRes.status).toBe(201)
    const report = (await reportRes.json()).report
    const listRes = await listReportsRoute(req('/x', { headers: { cookie: ownerCookie } }), ctx(community.id))
    expect((await listRes.json()).reports[0].id).toBe(report.id)
    const memberList = await listReportsRoute(req('/x', { headers: { cookie: memberCookie } }), ctx(community.id))
    expect(memberList.status).toBe(403)
    const resolveRes = await resolveReportRoute(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: ownerCookie }, body: JSON.stringify({ reportId: report.id }) }),
      ctx(community.id),
    )
    expect(resolveRes.status).toBe(200)
  })

  it('lists contacts and reads/updates prefs for the session user', async () => {
    const { memberCookie } = await makeCommunityWithMember('alice16', 'bob16', 'contacts-route')
    const contacts = await (await listContactsRoute(req('/x', { headers: { cookie: memberCookie } }))).json()
    expect(Array.isArray(contacts.communityMembers)).toBe(true)
    const prefs = await (await getPrefsRoute(req('/x', { headers: { cookie: memberCookie } }))).json()
    expect(prefs.prefs.theme).toBe('system')
    const patched = await patchPrefs(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: memberCookie }, body: JSON.stringify({ theme: 'dark' }) }),
    )
    expect((await patched.json()).prefs.theme).toBe('dark')
    const bad = await patchPrefs(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: memberCookie }, body: JSON.stringify({ theme: 'neon' }) }),
    )
    expect(bad.status).toBe(400)
  })

  it('sets the current-community cookie and rejects anonymous callers', async () => {
    await registerAndLogin('alice17')
    const anon = await setCurrentCommunity(req('/api/prefs/current-community', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spaceId: 'x' }) }))
    expect(anon.status).toBe(401)
    const ok = await setCurrentCommunity(
      req('/api/prefs/current-community', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookieFor('alice17') },
        body: JSON.stringify({ spaceId: 'abc' }),
      }),
    )
    expect(ok.status).toBe(200)
    expect(ok.headers.get('set-cookie')).toContain('hicomu_current_community=abc')
  })

  it('unmask is site-admin only and writes a site audit entry', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice18', 'bob18', 'unmask-route')
    await createAdminUser({ username: 'root18', password: 'password123', displayName: 'R', avatarColor: '#3b82f6' })
    const postRes = await createFeedPost(
      req(`/api/communities/${community.id}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'secret', anonymous: true }),
      }),
      contentCtx(community.id, 'feed'),
    )
    const item = (await postRes.json()).item
    const payload = JSON.stringify({ spaceId: community.id, pluginId: 'feed', contentId: item.id, reason: 'abuse' })

    // A regular member is forbidden.
    const asMember = await unmask(
      req('/x', { method: 'POST', headers: { 'content-type': 'application/json', cookie: ownerCookie }, body: payload }),
    )
    expect(asMember.status).toBe(403)

    const asAdmin = await unmask(
      req('/x', { method: 'POST', headers: { 'content-type': 'application/json', cookie: cookieFor('root18') }, body: payload }),
    )
    expect(asAdmin.status).toBe(200)
    expect((await asAdmin.json()).authorUsername).toBe('bob18')
    const audit = await listSiteAudit(10)
    expect(audit.some((event) => event.action === 'content.unmask' && event.actor === 'root18' && event.targetId === item.id)).toBe(true)
  })

  it('unmask rejects traversal-shaped plugin ids and non-UUID community ids with 404', async () => {
    await createAdminUser({ username: 'root21', password: 'password123', displayName: 'R', avatarColor: '#3b82f6' })
    const cookie = cookieFor('root21')
    const traversal = await unmask(
      req('/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ spaceId: '00000000-0000-0000-0000-000000000000', pluginId: '../../foo', contentId: 'x' }),
      }),
    )
    expect(traversal.status).toBe(404)
    expect((await traversal.json()).error).toBe('not_found')
    const badCommunity = await unmask(
      req('/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ spaceId: '../../../etc', pluginId: 'feed', contentId: 'x' }),
      }),
    )
    expect(badCommunity.status).toBe(404)
    expect((await badCommunity.json()).error).toBe('not_found')
  })

  it('rejects traversal-shaped plugin ids and disabled plugins on content routes', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice20', 'bob20', 'traversal-route')
    const postRes = await createFeedPost(
      req(`/api/communities/${community.id}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'target' }),
      }),
      contentCtx(community.id, 'feed'),
    )
    const item = (await postRes.json()).item
    const traversal = '../../etc'
    const ctxT = contentCtx(community.id, traversal)
    const itemCtxT = itemCtx(community.id, traversal, item.id)
    expect((await listFeed(req('/x', { headers: { cookie: memberCookie } }), ctxT)).status).toBe(404)
    expect(
      (
        await createFeedPost(
          req('/x', { method: 'POST', headers: { 'content-type': 'application/json', cookie: memberCookie }, body: JSON.stringify({ body: 'x' }) }),
          ctxT,
        )
      ).status,
    ).toBe(404)
    expect(
      (
        await patchContent(
          req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: memberCookie }, body: JSON.stringify({ body: 'x' }) }),
          itemCtxT,
        )
      ).status,
    ).toBe(404)
    const delTraversal = await deleteContent(req('/x', { method: 'DELETE', headers: { cookie: memberCookie } }), itemCtxT)
    expect(delTraversal.status).toBe(404)

    // An installed-but-disabled plugin is also 404 on the item routes.
    await patchPlugins(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: ownerCookie }, body: JSON.stringify({ pluginId: 'feed', enabled: false }) }),
      ctx(community.id),
    )
    const disabledGet = await listFeed(req('/x', { headers: { cookie: memberCookie } }), contentCtx(community.id, 'feed'))
    expect(disabledGet.status).toBe(404)
    const disabledPatch = await patchContent(
      req('/x', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: memberCookie }, body: JSON.stringify({ body: 'x' }) }),
      itemCtx(community.id, 'feed', item.id),
    )
    expect(disabledPatch.status).toBe(404)
    const disabledDelete = await deleteContent(req('/x', { method: 'DELETE', headers: { cookie: memberCookie } }), itemCtx(community.id, 'feed', item.id))
    expect(disabledDelete.status).toBe(404)
  })

  it('rejects reports that point at a missing plugin or content', async () => {
    const { community, memberCookie } = await makeCommunityWithMember('alice21', 'bob21', 'report-targets-route')
    const ghost = await createReportRoute(
      req('/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ pluginId: 'ghost', contentId: 'c1', reason: 'spam' }),
      }),
      ctx(community.id),
    )
    expect(ghost.status).toBe(404)
    const missing = await createReportRoute(
      req('/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ pluginId: 'feed', contentId: 'nope', reason: 'spam' }),
      }),
      ctx(community.id),
    )
    expect(missing.status).toBe(404)
    expect((await missing.json()).error).toBe('content_not_found')
  })

  it('rejects foreign-community and external media URLs on a post', async () => {
    const { community, memberCookie } = await makeCommunityWithMember('alice22', 'bob22', 'media-url-route')
    const other = await createCommunity({ owner: 'alice22', name: 'Other', slug: 'media-url-other' })
    const foreign = await createFeedPost(
      req('/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'x', media: [`/api/media/${other.id}/abc123.png`] }),
      }),
      contentCtx(community.id, 'feed'),
    )
    expect(foreign.status).toBe(400)
    expect((await foreign.json()).error).toBe('invalid_media')
    const external = await createFeedPost(
      req('/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'x', media: ['https://evil.example/a.png'] }),
      }),
      contentCtx(community.id, 'feed'),
    )
    expect(external.status).toBe(400)
  })

  it('ignores a negative before cursor instead of returning an empty page', async () => {
    const { community, memberCookie } = await makeCommunityWithMember('alice23', 'bob23', 'before-route')
    await createFeedPost(
      req('/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'visible' }),
      }),
      contentCtx(community.id, 'feed'),
    )
    const res = await listFeed(req('/x?before=-5', { headers: { cookie: memberCookie } }), contentCtx(community.id, 'feed'))
    const body = await res.json()
    expect(body.items[0].body).toBe('visible')
  })

  it('sends a DM into an existing thread via POST /api/dm/[threadId]', async () => {
    const { community, ownerCookie, memberCookie } = await makeCommunityWithMember('alice19', 'bob19', 'thread-route')
    await sendDirect(
      req('/api/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ownerCookie },
        body: JSON.stringify({ to: 'bob19', body: 'first', originSpaceId: community.id }),
      }),
    )
    const threads = await (await listThreadsRoute(req('/api/dm', { headers: { cookie: memberCookie } }))).json()
    const threadId = threads.threads[0].id
    const reply = await sendInThread(
      req(`/api/dm/${threadId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memberCookie },
        body: JSON.stringify({ body: 'reply' }),
      }),
      { params: Promise.resolve({ threadId }) },
    )
    expect(reply.status).toBe(201)
    const messages = await (
      await listDirect(req(`/api/dm/${threadId}`, { headers: { cookie: ownerCookie } }), { params: Promise.resolve({ threadId }) })
    ).json()
    expect(messages.messages.map((m: { body: string }) => m.body)).toEqual(['first', 'reply'])
  })
})

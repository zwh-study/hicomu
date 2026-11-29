import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { addMember, createCommunity, createHome, getHomeBySlug } from '../lib/communities'
import { addFriend } from '../lib/dm'
import { signSession } from '../lib/auth'
import { installPlugin, loadCommunityManifest } from '../lib/plugins/host'
import { PATCH as patchHome } from '../app/api/homes/[id]/route'
import { PATCH as patchPlugins } from '../app/api/homes/[id]/plugins/route'
import { PATCH as patchModule } from '../app/api/homes/[id]/portal/modules/[moduleId]/route'
import { savePortalConfig } from '../lib/portal'
import { POST as uploadMedia } from '../app/api/homes/[id]/media/route'
import { GET as getContent, POST as createContentRoute } from '../app/api/homes/[id]/content/[plugin]/route'
import { GET as getMedia } from '../app/api/media/[spaceId]/[file]/route'
import type { Space } from '../lib/types'

let dir: string
let aliceHome: Space

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-home-routes-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
  aliceHome = await createHome({ owner: 'alice', name: 'Alice Home' })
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

const homeCtx = (id: string) => ({ params: Promise.resolve({ id }) })
const contentCtx = (id: string, plugin: string) => ({ params: Promise.resolve({ id, plugin }) })
const mediaCtx = (spaceId: string, file: string) => ({ params: Promise.resolve({ spaceId, file }) })
const moduleCtx = (id: string, moduleId: string) => ({ params: Promise.resolve({ id, moduleId }) })

function send(url: string, method: string, body: unknown, cookie: string): Request {
  return req(url, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

describe('home routes (M2.5)', () => {
  it('lets only the owner change the name and privacy switch', async () => {
    const denied = await patchHome(
      send(`/api/homes/${aliceHome.id}`, 'PATCH', { visibility: 'friends' }, cookieFor('bob')),
      homeCtx(aliceHome.id),
    )
    expect(denied.status).toBe(404)

    const ok = await patchHome(
      send(
        `/api/homes/${aliceHome.id}`,
        'PATCH',
        { name: 'Alice 的小屋', intro: '欢迎', visibility: 'friends' },
        cookieFor('alice'),
      ),
      homeCtx(aliceHome.id),
    )
    expect(ok.status).toBe(200)
    const home = await getHomeBySlug('alice')
    expect(home?.name).toBe('Alice 的小屋')
    expect(home?.intro).toBe('欢迎')
    expect(home?.visibility).toBe('friends')
    expect((await loadCommunityManifest(aliceHome.id)).visibility).toBe('friends')

    const invalid = await patchHome(
      send(`/api/homes/${aliceHome.id}`, 'PATCH', { visibility: 'private' }, cookieFor('alice')),
      homeCtx(aliceHome.id),
    )
    expect(invalid.status).toBe(400)
  })

  it('writes only as the owner and reads according to home visibility', async () => {
    const created = await createContentRoute(
      send(
        `/api/homes/${aliceHome.id}/content/blog`,
        'POST',
        { title: '第一篇文章', body: '正文', format: 'markdown' },
        cookieFor('alice'),
      ),
      contentCtx(aliceHome.id, 'blog'),
    )
    expect(created.status).toBe(201)

    // self home: even a logged-in stranger gets a 404.
    const stranger = await getContent(
      req(`/api/homes/${aliceHome.id}/content/blog`, { headers: { cookie: cookieFor('bob') } }),
      contentCtx(aliceHome.id, 'blog'),
    )
    expect(stranger.status).toBe(404)

    await patchHome(
      send(`/api/homes/${aliceHome.id}`, 'PATCH', { visibility: 'friends' }, cookieFor('alice')),
      homeCtx(aliceHome.id),
    )
    const shared = await createCommunity({ owner: 'alice', name: 'Shared', slug: 'shared' })
    await addMember(shared.id, 'bob')
    await addFriend('alice', 'bob')

    const friend = await getContent(
      req(`/api/homes/${aliceHome.id}/content/blog`, { headers: { cookie: cookieFor('bob') } }),
      contentCtx(aliceHome.id, 'blog'),
    )
    expect(friend.status).toBe(200)
    const friendItems = (await friend.json()) as { items: { title: string }[] }
    expect(friendItems.items.map((item) => item.title)).toEqual(['第一篇文章'])

    const stillStranger = await getContent(
      req(`/api/homes/${aliceHome.id}/content/blog`, { headers: { cookie: cookieFor('carol') } }),
      contentCtx(aliceHome.id, 'blog'),
    )
    expect(stillStranger.status).toBe(404)

    const friendWrite = await createContentRoute(
      send(
        `/api/homes/${aliceHome.id}/content/blog`,
        'POST',
        { title: '我也想写', body: '正文' },
        cookieFor('bob'),
      ),
      contentCtx(aliceHome.id, 'blog'),
    )
    expect(friendWrite.status).toBe(404)
  })

  it('changes home plugins owner-only and rejects community-only plugins', async () => {
    const denied = await patchPlugins(
      send(`/api/homes/${aliceHome.id}/plugins`, 'PATCH', { pluginId: 'blog', enabled: false }, cookieFor('bob')),
      homeCtx(aliceHome.id),
    )
    expect(denied.status).toBe(404)

    const notHomePlugin = await patchPlugins(
      send(`/api/homes/${aliceHome.id}/plugins`, 'PATCH', { pluginId: 'feed', install: true }, cookieFor('alice')),
      homeCtx(aliceHome.id),
    )
    expect(notHomePlugin.status).toBe(400)

    const off = await patchPlugins(
      send(`/api/homes/${aliceHome.id}/plugins`, 'PATCH', { pluginId: 'blog', enabled: false }, cookieFor('alice')),
      homeCtx(aliceHome.id),
    )
    expect(off.status).toBe(200)

    const hidden = await getContent(
      req(`/api/homes/${aliceHome.id}/content/blog`, { headers: { cookie: cookieFor('alice') } }),
      contentCtx(aliceHome.id, 'blog'),
    )
    expect(hidden.status).toBe(404)

    const on = await patchPlugins(
      send(`/api/homes/${aliceHome.id}/plugins`, 'PATCH', { pluginId: 'blog', enabled: true }, cookieFor('alice')),
      homeCtx(aliceHome.id),
    )
    expect(on.status).toBe(200)
  })

  it('uploads and serves home media only to viewers homeAccess admits', async () => {
    const form = new FormData()
    form.append('file', new File([PNG], 'a.png', { type: 'image/png' }))
    const uploaded = await uploadMedia(
      req(`/api/homes/${aliceHome.id}/media`, {
        method: 'POST',
        headers: { cookie: cookieFor('alice') },
        body: form,
      }),
      homeCtx(aliceHome.id),
    )
    expect(uploaded.status).toBe(201)
    const { url } = (await uploaded.json()) as { url: string }
    const file = url.split('/').pop()!

    const ownerRead = await getMedia(
      req(url, { headers: { cookie: cookieFor('alice') } }),
      mediaCtx(aliceHome.id, file),
    )
    expect(ownerRead.status).toBe(200)

    const strangerRead = await getMedia(
      req(url, { headers: { cookie: cookieFor('bob') } }),
      mediaCtx(aliceHome.id, file),
    )
    expect(strangerRead.status).toBe(404)

    // A public home's media is readable without a cookie, and shared caches may keep it.
    await patchHome(
      send(`/api/homes/${aliceHome.id}`, 'PATCH', { visibility: 'public' }, cookieFor('alice')),
      homeCtx(aliceHome.id),
    )
    const guestRead = await getMedia(req(url), mediaCtx(aliceHome.id, file))
    expect(guestRead.status).toBe(200)
    expect(guestRead.headers.get('cache-control')).toContain('public')
  })

  it('edits one text-block module on a home, owner-only', async () => {
    await installPlugin(aliceHome.id, 'text-block')
    const portal = await savePortalConfig(
      aliceHome.id,
      {
        preset: 'stream',
        modules: [
          { pluginId: 'space-header', mode: 'header' },
          { pluginId: 'text-block', mode: 'text', config: { text: '旧文字' } },
        ],
      },
      'alice',
    )
    const textModule = portal.modules.find((module) => module.pluginId === 'text-block')!

    const denied = await patchModule(
      send(
        `/api/homes/${aliceHome.id}/portal/modules/${textModule.id}`,
        'PATCH',
        { title: '公告', config: { text: '别人不能改' } },
        cookieFor('bob'),
      ),
      moduleCtx(aliceHome.id, textModule.id),
    )
    expect(denied.status).toBe(404)

    const ok = await patchModule(
      send(
        `/api/homes/${aliceHome.id}/portal/modules/${textModule.id}`,
        'PATCH',
        {
          title: '公告',
          config: { text: '欢迎来我家\n第二行', align: 'right', size: 20, color: '#22c55e' },
        },
        cookieFor('alice'),
      ),
      moduleCtx(aliceHome.id, textModule.id),
    )
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({
      title: '公告',
      config: { text: '欢迎来我家\n第二行', align: 'right', size: 20, color: '#22c55e' },
    })
    const stored = (await loadCommunityManifest(aliceHome.id)).portal?.modules.find(
      (module) => module.id === textModule.id,
    )
    expect(stored?.title).toBe('公告')
    expect(stored?.config).toEqual({
      text: '欢迎来我家\n第二行',
      align: 'right',
      size: 20,
      color: '#22c55e',
    })

    const tooLong = await patchModule(
      send(
        `/api/homes/${aliceHome.id}/portal/modules/${textModule.id}`,
        'PATCH',
        { config: { text: 'x'.repeat(5001) } },
        cookieFor('alice'),
      ),
      moduleCtx(aliceHome.id, textModule.id),
    )
    expect(tooLong.status).toBe(400)
  })
})

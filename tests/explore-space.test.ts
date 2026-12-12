import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { signSession } from '../lib/auth'
import { createAdminUser, createUser, loadUsers, saveUsers } from '../lib/users'
import {
  EXPLORE_SPACE_ID,
  createCommunity,
  ensureExploreSpace,
  getExploreSpace,
  loadCommunities,
  saveCommunities,
} from '../lib/communities'
import { loadCommunityManifest } from '../lib/plugins/host'
import { moduleModesFor } from '../lib/portal-modules'
import { parsePortalConfig, resolvePortalModules, savePortalConfig } from '../lib/portal'
import { filterExploreModulesForViewer } from '../lib/portal-config'
import { PATCH as patchExploreRoute } from '../app/api/explore/route'
import { PATCH as patchExplorePortalRoute } from '../app/api/explore/portal/route'
import { PATCH as patchExplorePluginsRoute } from '../app/api/explore/plugins/route'
import { POST as postExploreMediaRoute } from '../app/api/explore/media/route'
import { GET as getMediaRoute } from '../app/api/media/[spaceId]/[file]/route'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-explore-space-'))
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

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
])

describe('explore space', () => {
  it('lazily creates one public singleton with the feed module, idempotently', async () => {
    const space = await ensureExploreSpace()
    expect(space).toMatchObject({
      id: EXPLORE_SPACE_ID,
      kind: 'explore',
      slug: 'explore',
      name: '探索',
      visibility: 'public',
    })
    expect(await ensureExploreSpace()).toEqual(space)

    const manifest = await loadCommunityManifest(space.id)
    expect(manifest.plugins.map((install) => install.id)).toEqual(['explore'])
    expect(manifest.portal?.modules.map((module) => [module.pluginId, module.mode, module.limit])).toEqual([
      ['explore', 'explore', 20],
    ])
  })

  it('survives a community-list save and stays out of loadCommunities', async () => {
    const explore = await ensureExploreSpace()
    await createCommunity({ owner: 'owner', name: '社区', slug: 'some-community' })
    await saveCommunities(await loadCommunities())
    expect(await getExploreSpace()).toMatchObject({ id: explore.id, kind: 'explore' })
    expect((await loadCommunities()).map((space) => space.kind)).not.toContain('explore')
  })

  it('allows at most one explore module and only explores catalog plugins', async () => {
    expect(moduleModesFor('explore')).toEqual(['explore'])
    expect(() =>
      parsePortalConfig({
        modules: [
          { pluginId: 'explore', mode: 'explore' },
          { pluginId: 'explore', mode: 'explore' },
        ],
      }),
    ).toThrow('invalid_portal')

    const space = await ensureExploreSpace()
    await savePortalConfig(
      space.id,
      {
        modules: [
          { pluginId: 'explore', mode: 'explore', limit: 10 },
          { pluginId: 'text-block', mode: 'text', config: { text: '全站公开内容' } },
        ],
      },
      'owner',
    )
    const manifest = await loadCommunityManifest(space.id)
    expect(manifest.portal?.modules.map((module) => module.pluginId)).toEqual([
      'explore',
      'text-block',
    ])

    // The same feed module is rejected on a community, even through the library API.
    const community = await createCommunity({ owner: 'owner', name: '社区', slug: 'explore-guard' })
    await expect(
      savePortalConfig(community.id, { modules: [{ pluginId: 'explore', mode: 'explore' }] }, 'owner'),
    ).rejects.toThrow('invalid_portal')
  })
})

describe('explore routes', () => {
  it('lets the owner and admins edit the page, but not ordinary members', async () => {
    const denied = await patchExploreRoute(
      req('/api/explore', withCookie(cookieFor('member'), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '探索' }),
      })),
    )
    expect(denied.status).toBe(403)

    const admin = await patchExploreRoute(
      req('/api/explore', withCookie(cookieFor('admin'), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '发现', intro: '看看大家在公开社区写了什么。', primary: '#123456' }),
      })),
    )
    expect(admin.status).toBe(200)
    const space = await getExploreSpace()
    expect(space).toMatchObject({
      name: '发现',
      intro: '看看大家在公开社区写了什么。',
      visibility: 'public',
      theme: { primary: '#123456' },
    })

    const ownerPortal = await patchExplorePortalRoute(
      req('/api/explore/portal', withCookie(cookieFor('owner'), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ portal: { modules: [{ pluginId: 'explore', mode: 'explore', limit: 12 }] } }),
      })),
    )
    expect(ownerPortal.status).toBe(200)

    const badPlugin = await patchExplorePluginsRoute(
      req('/api/explore/plugins', withCookie(cookieFor('admin'), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId: 'chat', install: true }),
      })),
    )
    expect(badPlugin.status).toBe(400)

    const installText = await patchExplorePluginsRoute(
      req('/api/explore/plugins', withCookie(cookieFor('admin'), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId: 'text-block', install: true }),
      })),
    )
    expect(installText.status).toBe(200)
  })

  it('uploads and serves explore media publicly, including byte ranges', async () => {
    const space = await ensureExploreSpace()
    const form = new FormData()
    form.append('file', new File([PNG], 'pixel.png', { type: 'image/png' }))
    const upload = await postExploreMediaRoute(
      req('/api/explore/media', withCookie(cookieFor('admin'), { method: 'POST', body: form })),
    )
    expect(upload.status).toBe(201)
    const saved = (await upload.json()) as { url: string }
    const file = saved.url.split('/').pop()!
    expect(file).toMatch(/\.png$/)

    // A guest can read public explore media; this is what the public page renders.
    const guest = await getMediaRoute(req(`/api/media/${space.id}/${file}`), {
      params: Promise.resolve({ spaceId: space.id, file }),
    })
    expect(guest.status).toBe(200)
    expect(guest.headers.get('content-type')).toBe('image/png')

    const ranged = await getMediaRoute(
      req(`/api/media/${space.id}/${file}`, { headers: { range: 'bytes=0-7' } }),
      { params: Promise.resolve({ spaceId: space.id, file }) },
    )
    expect(ranged.status).toBe(206)
    expect(ranged.headers.get('content-range')).toBe(`bytes 0-7/${PNG.length}`)
  })

  it('persists registeredOnly on explore modules and hides them from guests', async () => {
    const space = await ensureExploreSpace()
    const patch = await patchExplorePortalRoute(
      req(
        '/api/explore/portal',
        withCookie(cookieFor('admin'), {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            portal: {
              modules: [
                {
                  pluginId: 'text-block',
                  mode: 'text',
                  title: '公开提示',
                  limit: 10,
                  config: { text: '所有人可见' },
                },
                {
                  pluginId: 'text-block',
                  mode: 'text',
                  title: '会员专享',
                  limit: 10,
                  config: { text: '仅注册用户可预览', registeredOnly: true },
                },
              ],
            },
          }),
        }),
      ),
    )
    expect(patch.status).toBe(200)

    const manifest = await loadCommunityManifest(space.id)
    const resolved = resolvePortalModules(manifest, [], 'explore')
    expect(resolved).toHaveLength(2)
    expect(filterExploreModulesForViewer(resolved, false).map((m) => m.title)).toEqual(['公开提示'])
    expect(filterExploreModulesForViewer(resolved, true).map((m) => m.title)).toEqual([
      '公开提示',
      '会员专享',
    ])
  })
})

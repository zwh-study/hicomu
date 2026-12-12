import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createUser } from '../lib/users'
import { addMember, createCommunity } from '../lib/communities'
import { signSession } from '../lib/auth'
import {
  listApprovedCommunityPlugins,
  reviewCommunityPlugin,
  submitCommunityPlugin,
} from '../lib/community-plugins'
import { getInstalledPlugin, loadCommunityManifest } from '../lib/plugins/host'
import { POST as submitPluginRoute } from '../app/api/me/plugins/route'
import { POST as reviewPluginRoute } from '../app/api/admin/plugins/[pluginId]/review/route'
import { PATCH as patchPluginsRoute } from '../app/api/communities/[id]/plugins/route'
import { POST as callPluginRoute } from '../app/api/communities/[id]/plugins/[pluginId]/call/route'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-m4-routes-'))
  process.env.HICOMU_DATA_DIR = dir
  await createAdminUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
  await createUser({ username: 'dave', password: 'password123', displayName: 'Dave', avatarColor: '#a855f7' })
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

function send(url: string, method: string, body: unknown, cookie: string): Request {
  return req(url, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

const pluginCtx = (pluginId: string) => ({ params: Promise.resolve({ pluginId }) })
const communityCtx = (id: string) => ({ params: Promise.resolve({ id }) })
const callCtx = (id: string, pluginId: string) => ({ params: Promise.resolve({ id, pluginId }) })

async function origin() {
  const community = await createCommunity({ owner: 'alice', name: 'M4', slug: 'm4-routes' })
  await addMember(community.id, 'bob', 'builder')
  await addMember(community.id, 'carol')
  return community
}

async function submit(communityId: string, actor = 'bob'): Promise<string> {
  const res = await submitPluginRoute(
    send(
      '/api/me/plugins',
      'POST',
      {
        communityId,
        name: '公告板',
        description: '一条条公告',
        version: '1.0.0',
        icon: 'feed',
        permissions: ['content.read', 'content.write'],
        code: '<!doctype html><html><body><h1>公告</h1></body></html>',
      },
      cookieFor(actor),
    ),
  )
  expect(res.status).toBe(200)
  const data = (await res.json()) as { pluginId: string }
  return data.pluginId
}

describe('M4 routes', () => {
  it('submits as a builder, reviews as a site admin, installs and calls', async () => {
    const community = await origin()
    const pluginId = await submit(community.id)

    // Not in the library before approval, so install is refused.
    const earlyInstall = await patchPluginsRoute(
      send(`/api/communities/${community.id}/plugins`, 'PATCH', { pluginId, install: true }, cookieFor('alice')),
      communityCtx(community.id),
    )
    expect(earlyInstall.status).toBe(404)
    expect(await listApprovedCommunityPlugins()).toEqual([])

    const bobReview = await reviewPluginRoute(
      send(`/api/admin/plugins/${pluginId}/review`, 'POST', { action: 'approve', version: '1.0.0' }, cookieFor('bob')),
      pluginCtx(pluginId),
    )
    expect(bobReview.status).toBe(403)

    const review = await reviewPluginRoute(
      send(
        `/api/admin/plugins/${pluginId}/review`,
        'POST',
        { action: 'approve', version: '1.0.0' },
        cookieFor('alice'),
      ),
      pluginCtx(pluginId),
    )
    expect(review.status).toBe(200)
    expect((await listApprovedCommunityPlugins()).map((plugin) => plugin.id)).toEqual([pluginId])

    const install = await patchPluginsRoute(
      send(`/api/communities/${community.id}/plugins`, 'PATCH', { pluginId, install: true }, cookieFor('alice')),
      communityCtx(community.id),
    )
    expect(install.status).toBe(200)
    expect((await getInstalledPlugin(community.id, pluginId))?.plugin.version).toBe('1.0.0')

    const called = await callPluginRoute(
      send(
        `/api/communities/${community.id}/plugins/${pluginId}/call`,
        'POST',
        { method: 'space.get', params: {} },
        cookieFor('bob'),
      ),
      callCtx(community.id, pluginId),
    )
    expect(called.status).toBe(200)
    const data = (await called.json()) as { ok: boolean; result: { slug: string } }
    expect(data.ok).toBe(true)
    expect(data.result.slug).toBe('m4-routes')

    // Non-members cannot reach the call API, even with a valid session.
    const outsider = await callPluginRoute(
      send(
        `/api/communities/${community.id}/plugins/${pluginId}/call`,
        'POST',
        { method: 'space.get', params: {} },
        cookieFor('dave'),
      ),
      callCtx(community.id, pluginId),
    )
    expect(outsider.status).toBe(404)
  })

  it('refuses submission from a plain member and refuses a second pending version', async () => {
    const community = await origin()
    const denied = await submitPluginRoute(
      send(
        '/api/me/plugins',
        'POST',
        {
          communityId: community.id,
          name: '越权',
          description: 'x',
          version: '1.0.0',
          icon: 'puzzle',
          permissions: [],
          code: '<html><body>x</body></html>',
        },
        cookieFor('carol'),
      ),
    )
    expect(denied.status).toBe(403)

    const pluginId = await submit(community.id)
    const pending = await submitPluginRoute(
      send(
        '/api/me/plugins',
        'POST',
        {
          communityId: community.id,
          pluginId,
          name: '公告板',
          description: '一条条公告',
          version: '1.0.1',
          icon: 'feed',
          permissions: [],
          code: '<html><body>v2</body></html>',
        },
        cookieFor('bob'),
      ),
    )
    expect(pending.status).toBe(409)
  })

  it('upgrades and uninstalls through the owner plugin route', async () => {
    const community = await origin()
    const pluginId = await submit(community.id)
    await reviewCommunityPlugin({ pluginId, action: 'approve', version: '1.0.0', actor: 'alice' })
    await patchPluginsRoute(
      send(`/api/communities/${community.id}/plugins`, 'PATCH', { pluginId, install: true }, cookieFor('alice')),
      communityCtx(community.id),
    )

    await submitCommunityPlugin({
      actor: 'bob',
      communityId: community.id,
      pluginId,
      name: '公告板',
      description: '一条条公告',
      version: '1.1.0',
      icon: 'feed',
      permissions: [],
      code: '<html><body>v2</body></html>',
    })
    await reviewCommunityPlugin({ pluginId, action: 'approve', version: '1.1.0', actor: 'alice' })

    const upgraded = await patchPluginsRoute(
      send(`/api/communities/${community.id}/plugins`, 'PATCH', { pluginId, upgrade: true }, cookieFor('alice')),
      communityCtx(community.id),
    )
    expect(upgraded.status).toBe(200)
    expect((await getInstalledPlugin(community.id, pluginId))?.plugin.version).toBe('1.1.0')

    const uninstalled = await patchPluginsRoute(
      send(`/api/communities/${community.id}/plugins`, 'PATCH', { pluginId, uninstall: true }, cookieFor('alice')),
      communityCtx(community.id),
    )
    expect(uninstalled.status).toBe(200)
    expect((await loadCommunityManifest(community.id)).plugins.some((entry) => entry.id === pluginId)).toBe(false)
  })
})

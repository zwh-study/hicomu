import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { addMember, createCommunity, getMembership } from '../lib/communities'
import { signSession } from '../lib/auth'
import { installPlugin, loadCommunityManifest, setJoinPlugin } from '../lib/plugins/host'
import { createContent, loadContent } from '../lib/content'
import { getPlugin } from '../lib/plugins/registry'
import { PATCH as installOrTogglePlugin } from '../app/api/communities/[id]/plugins/route'
import { POST as joinRoute } from '../app/api/communities/[id]/join/route'
import { GET as listJoinRequestsRoute, PATCH as decideJoinRequestRoute } from '../app/api/communities/[id]/join-requests/route'
import { POST as createContentRoute } from '../app/api/communities/[id]/content/[plugin]/route'
import { POST as answerRoute } from '../app/api/communities/[id]/qa/answers/route'
import { GET as exportTemplateRoute } from '../app/api/communities/[id]/template/route'
import { PATCH as patchPortal } from '../app/api/communities/[id]/portal/route'
import { PATCH as patchModule } from '../app/api/communities/[id]/portal/modules/[moduleId]/route'
import { savePortalConfig } from '../lib/portal'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-m2-routes-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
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
const pluginCtx = (id: string, plugin: string) => ({ params: Promise.resolve({ id, plugin }) })
const moduleCtx = (id: string, moduleId: string) => ({ params: Promise.resolve({ id, moduleId }) })

function send(url: string, method: string, body: unknown, cookie: string): Request {
  return req(url, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

describe('M2 routes', () => {
  it('lets an owner install the blog plugin; members cannot', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'M2', slug: 'm2-routes' })
    await addMember(community.id, 'bob')

    const denied = await installOrTogglePlugin(
      send(`/api/communities/${community.id}/plugins`, 'PATCH', { pluginId: 'blog', install: true }, cookieFor('bob')),
      ctx(community.id),
    )
    expect(denied.status).toBe(403)

    const ok = await installOrTogglePlugin(
      send(`/api/communities/${community.id}/plugins`, 'PATCH', { pluginId: 'blog', install: true }, cookieFor('alice')),
      ctx(community.id),
    )
    expect(ok.status).toBe(200)
    expect((await loadCommunityManifest(community.id)).plugins.some((plugin) => plugin.id === 'blog')).toBe(true)
  })

  it('records a join request and only admits after the owner approves it', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Apply', slug: 'm2-apply' })
    await setJoinPlugin(community.id, 'join-request', 'alice')

    const pending = await joinRoute(
      send(`/api/communities/${community.id}/join`, 'POST', { message: '让我进去' }, cookieFor('bob')),
      ctx(community.id),
    )
    expect(pending.status).toBe(200)
    expect(await pending.json()).toEqual({ status: 'pending' })
    expect(await getMembership(community.id, 'bob')).toBeNull()

    const list = await listJoinRequestsRoute(
      req(`/api/communities/${community.id}/join-requests`, { headers: { cookie: cookieFor('alice') } }),
      ctx(community.id),
    )
    expect(list.status).toBe(200)
    const listed = (await list.json()) as { requests: { id: string; message: string }[] }
    expect(listed.requests).toHaveLength(1)

    const approved = await decideJoinRequestRoute(
      send(
        `/api/communities/${community.id}/join-requests`,
        'PATCH',
        { requestId: listed.requests[0].id, action: 'approve' },
        cookieFor('alice'),
      ),
      ctx(community.id),
    )
    expect(approved.status).toBe(200)
    expect((await getMembership(community.id, 'bob'))?.role).toBe('member')
  })

  it('open-join admits through the same join route without a code', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Open', slug: 'm2-open' })
    await setJoinPlugin(community.id, 'open-join', 'alice')
    const joined = await joinRoute(
      send(`/api/communities/${community.id}/join`, 'POST', {}, cookieFor('carol')),
      ctx(community.id),
    )
    expect(joined.status).toBe(200)
    expect(await joined.json()).toEqual({ status: 'joined' })
    expect((await getMembership(community.id, 'carol'))?.role).toBe('member')
  })

  it('accepts answers only through the qa route and attaches the question id', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'QA', slug: 'm2-qa' })
    await installPlugin(community.id, 'qa')
    const created = await createContentRoute(
      send(
        `/api/communities/${community.id}/content/qa`,
        'POST',
        { title: '问题标题', body: '问题正文' },
        cookieFor('alice'),
      ),
      pluginCtx(community.id, 'qa'),
    )
    expect(created.status).toBe(201)
    const question = ((await created.json()) as { item: { id: string } }).item

    const answered = await answerRoute(
      send(
        `/api/communities/${community.id}/qa/answers`,
        'POST',
        { questionId: question.id, body: '回答正文' },
        cookieFor('alice'),
      ),
      ctx(community.id),
    )
    expect(answered.status).toBe(201)
    const stored = await loadContent(community.id, 'qa')
    const answer = stored.find((item) => item.body === '回答正文')
    expect(answer?.parentId).toBe(question.id)

    // Outsiders of a private community get 404, not 403.
    const outsider = await answerRoute(
      send(
        `/api/communities/${community.id}/qa/answers`,
        'POST',
        { questionId: question.id, body: '外人也来答' },
        cookieFor('carol'),
      ),
      ctx(community.id),
    )
    expect(outsider.status).toBe(404)
  })

  it('saves the home form for owner/admin only and rejects bad configs', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Portal', slug: 'm2-portal' })
    await addMember(community.id, 'bob')
    const portal = {
      preset: 'hc',
      modules: [
        { pluginId: 'feed', mode: 'stream', limit: 5 },
        { pluginId: 'chat', mode: 'entry', limit: 5 },
      ],
    }

    const denied = await patchPortal(
      send(`/api/communities/${community.id}/portal`, 'PATCH', { portal }, cookieFor('bob')),
      ctx(community.id),
    )
    expect(denied.status).toBe(403)

    const ok = await patchPortal(
      send(`/api/communities/${community.id}/portal`, 'PATCH', { portal }, cookieFor('alice')),
      ctx(community.id),
    )
    expect(ok.status).toBe(200)
    expect((await loadCommunityManifest(community.id)).portal?.preset).toBe('hc')

    const invalid = await patchPortal(
      send(
        `/api/communities/${community.id}/portal`,
        'PATCH',
        { portal: { preset: 'hc', modules: [{ pluginId: 'nope', mode: 'entry' }] } },
        cookieFor('alice'),
      ),
      ctx(community.id),
    )
    expect(invalid.status).toBe(400)
  })

  it('exports a template to owner/admin only, with no content in the payload', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Export', slug: 'm2-export' })
    await addMember(community.id, 'bob', 'member')
    await createContent({
      community,
      plugin: getPlugin('feed'),
      author: (await findUser('alice'))!,
      body: '正文不能外泄',
      media: [],
      anonymous: false,
      visibility: 'members',
    })

    const owner = await exportTemplateRoute(
      req(`/api/communities/${community.id}/template`, { headers: { cookie: cookieFor('alice') } }),
      ctx(community.id),
    )
    expect(owner.status).toBe(200)
    expect(owner.headers.get('content-disposition')).toContain('attachment')
    const text = await owner.text()
    expect(text).not.toContain('正文不能外泄')
    expect(JSON.parse(text).kind).toBe('hicomu-template')

    const member = await exportTemplateRoute(
      req(`/api/communities/${community.id}/template`, { headers: { cookie: cookieFor('bob') } }),
      ctx(community.id),
    )
    expect(member.status).toBe(403)

    const outsider = await exportTemplateRoute(
      req(`/api/communities/${community.id}/template`, { headers: { cookie: cookieFor('carol') } }),
      ctx(community.id),
    )
    expect(outsider.status).toBe(404)
  })

  it('edits one text-block module instance, owner/admin only', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Text', slug: 'm2-text' })
    await addMember(community.id, 'bob')
    await installPlugin(community.id, 'text-block')
    const portal = await savePortalConfig(
      community.id,
      {
        preset: 'entry',
        modules: [
          { pluginId: 'space-header', mode: 'header' },
          { pluginId: 'text-block', mode: 'text', config: { text: '旧文字' } },
        ],
      },
      'alice',
    )
    const textModule = portal.modules.find((module) => module.pluginId === 'text-block')!
    const headerModule = portal.modules.find((module) => module.pluginId === 'space-header')!

    const denied = await patchModule(
      send(
        `/api/communities/${community.id}/portal/modules/${textModule.id}`,
        'PATCH',
        { title: '公告', config: { text: '成员不能改' } },
        cookieFor('bob'),
      ),
      moduleCtx(community.id, textModule.id),
    )
    expect(denied.status).toBe(403)

    const ok = await patchModule(
      send(
        `/api/communities/${community.id}/portal/modules/${textModule.id}`,
        'PATCH',
        {
          title: '公告',
          config: { text: '欢迎来到\n\n这里是固定文字。', align: 'center', size: 24, color: '#ff5500' },
        },
        cookieFor('alice'),
      ),
      moduleCtx(community.id, textModule.id),
    )
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({
      title: '公告',
      config: { text: '欢迎来到\n\n这里是固定文字。', align: 'center', size: 24, color: '#ff5500' },
    })
    const stored = (await loadCommunityManifest(community.id)).portal?.modules.find(
      (module) => module.id === textModule.id,
    )
    expect(stored?.title).toBe('公告')
    expect(stored?.config).toEqual({
      text: '欢迎来到\n\n这里是固定文字。',
      align: 'center',
      size: 24,
      color: '#ff5500',
    })

    const wrongModule = await patchModule(
      send(
        `/api/communities/${community.id}/portal/modules/${headerModule.id}`,
        'PATCH',
        { title: '不是文字块', config: { text: 'x' } },
        cookieFor('alice'),
      ),
      moduleCtx(community.id, headerModule.id),
    )
    expect(wrongModule.status).toBe(400)

    const tooLong = await patchModule(
      send(
        `/api/communities/${community.id}/portal/modules/${textModule.id}`,
        'PATCH',
        { config: { text: 'x'.repeat(5001) } },
        cookieFor('alice'),
      ),
      moduleCtx(community.id, textModule.id),
    )
    expect(tooLong.status).toBe(400)
  })
})

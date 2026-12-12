import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { createCommunity, getMembership } from '../lib/communities'
import { createBlogPost } from '../lib/blog'
import { createContent, hideContent, loadContent } from '../lib/content'
import { createQaAnswer, createQaQuestion } from '../lib/qa'
import { installPlugin, loadCommunityManifest } from '../lib/plugins/host'
import { getPlugin } from '../lib/plugins/registry'
import {
  effectivePreset,
  loadPortalStreams,
  parsePortalConfig,
  resolvePortalModules,
  savePortalConfig,
  starterModules,
} from '../lib/portal'
import { resolvePortalPlacements } from '../lib/portal-layout'
import { exportCommunityTemplate } from '../lib/community-template'
import { parseTemplate } from '../lib/templates'
import type { Space, User } from '../lib/types'

let dir: string
let alice: User
let bob: User

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-portal-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  alice = (await findUser('alice'))!
  bob = (await findUser('bob'))!
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

async function setup(): Promise<Space> {
  const community = await createCommunity({ owner: 'alice', name: 'Portal', slug: 'portal-test' })
  await installPlugin(community.id, 'blog')
  await installPlugin(community.id, 'qa')
  return community
}

describe('portal config', () => {
  it('parses and normalizes a valid config', () => {
    const portal = parsePortalConfig({
      preset: 'hc',
      modules: [
        { pluginId: 'blog', mode: 'stream', limit: 6 },
        { pluginId: 'chat', mode: 'stream', limit: 99 },
        { pluginId: 'blog', mode: 'entry', limit: 1 },
        { pluginId: 'feed', mode: 'stream', limit: 0 },
      ],
    })
    expect(portal.preset).toBe('hc')
    expect(portal.modules.map((module) => [module.pluginId, module.mode, module.limit])).toEqual([
      ['blog', 'stream', 6],
      // chat's only render shape is the pinned entry card
      ['chat', 'chat', 20],
      // The same plugin may appear again; instances are not folded.
      ['blog', 'entry', 1],
      ['feed', 'stream', 1],
    ])
    expect(portal.modules[0].config).toEqual({ layout: 'list' })
    expect(portal.modules.every((module) => module.id.length > 0)).toBe(true)
  })

  it('rejects malformed configs and unknown plugins', () => {
    expect(() => parsePortalConfig({ preset: 'nope', modules: [] })).toThrow('invalid_portal')
    expect(() => parsePortalConfig({ preset: 'hc', modules: [{ pluginId: 'nope', mode: 'entry' }] })).toThrow(
      'invalid_portal',
    )
    expect(() => parsePortalConfig({ preset: 'hc', modules: [{ pluginId: 'join-request', mode: 'entry' }] })).toThrow(
      'invalid_portal',
    )
  })

  it('resolves the saved instance list in order and can hide one instance', async () => {
    const community = await setup()
    await savePortalConfig(
      community.id,
      {
        preset: 'entry',
        modules: [
          { pluginId: 'space-header', mode: 'header' },
          { pluginId: 'chat', mode: 'chat' },
          { pluginId: 'blog', mode: 'entry' },
          { pluginId: 'blog', mode: 'stream', limit: 3 },
        ],
      },
      'alice',
    )
    const manifest = await loadCommunityManifest(community.id)
    const modules = resolvePortalModules(manifest)
    expect(modules.map((module) => [module.plugin.id, module.mode])).toEqual([
      ['space-header', 'header'],
      ['chat', 'chat'],
      ['blog', 'entry'],
      ['blog', 'stream'],
    ])
    const secondBlog = modules[3]
    expect(resolvePortalModules(manifest, [secondBlog.id]).map((module) => module.plugin.id)).toEqual([
      'space-header',
      'chat',
      'blog',
    ])
    // Legacy prefs stored plugin ids; they still hide every instance of that plugin.
    expect(resolvePortalModules(manifest, ['blog']).map((module) => module.plugin.id)).toEqual([
      'space-header',
      'chat',
    ])
    expect(effectivePreset(manifest)).toBe('entry')
  })

  it('builds an HC starter as ordinary module instances', () => {
    let next = 0
    const modules = starterModules(
      'hc',
      ['space-header', 'chat', 'blog', 'qa', 'programs'],
      'community',
      () => `id-${++next}`,
    )
    expect(modules.map((module) => [module.pluginId, module.mode])).toEqual([
      ['space-header', 'header'],
      ['blog', 'stream'],
      ['qa', 'stream'],
      ['blog', 'stream'],
      ['programs', 'stream'],
      ['blog', 'stream'],
      ['chat', 'chat'],
    ])
    expect(modules[0].config).toMatchObject({ style: 'hc' })
    expect(modules[1]).toMatchObject({ limit: 6, config: { layout: 'grid' } })
  })

  it('keeps a text block config on its module instance', async () => {
    const community = await setup()
    await installPlugin(community.id, 'text-block')
    await savePortalConfig(
      community.id,
      {
        preset: 'entry',
        modules: [
          { pluginId: 'space-header', mode: 'header' },
          {
            pluginId: 'text-block',
            mode: 'text',
            config: { text: '欢迎来到这个社区。', align: 'center', color: '#ff5500' },
          },
        ],
      },
      'alice',
    )
    const manifest = await loadCommunityManifest(community.id)
    const module = resolvePortalModules(manifest).find((entry) => entry.plugin.id === 'text-block')
    expect(module).toMatchObject({
      mode: 'text',
      config: { text: '欢迎来到这个社区。', align: 'center', color: '#ff5500' },
    })
  })

  it('saves a portal and keeps the legacy layout in sync', async () => {
    const community = await setup()
    await savePortalConfig(
      community.id,
      {
        preset: 'hc',
        modules: [
          { pluginId: 'blog', mode: 'stream', limit: 3 },
          { pluginId: 'qa', mode: 'stream', limit: 2 },
          { pluginId: 'feed', mode: 'entry', limit: 5 },
        ],
      },
      'alice',
    )
    const manifest = await loadCommunityManifest(community.id)
    expect(manifest.portal?.preset).toBe('hc')
    expect(manifest.layout).toEqual(['blog', 'qa', 'feed', 'space-header', 'chat'])
    expect(effectivePreset(manifest)).toBe('hc')
    await expect(savePortalConfig(community.id, { preset: 'hc', modules: [{ pluginId: 'nope' }] }, 'alice')).rejects.toThrow(
      'invalid_portal',
    )
  })
})

describe('portal streams', () => {
  it('reads blog/qa/feed previews with links and answer counts', async () => {
    const community = await setup()
    const plugin = getPlugin('blog')
    await createBlogPost({
      community,
      plugin,
      author: alice,
      title: '门户里的文章',
      body: '正文',
      media: [],
      visibility: 'members',
    })
    const qaPlugin = getPlugin('qa')
    const question = await createQaQuestion({
      community,
      plugin: qaPlugin,
      author: bob,
      title: '门户里的问题',
      body: '问题正文',
      anonymous: false,
      visibility: 'members',
    })
    await createQaAnswer({
      community,
      plugin: qaPlugin,
      author: alice,
      questionId: question.id,
      body: '回答',
      anonymous: false,
    })
    await createContent({
      community,
      plugin: getPlugin('feed'),
      author: bob,
      body: '动态正文',
      media: [],
      anonymous: false,
      visibility: 'members',
    })

    await savePortalConfig(
      community.id,
      {
        preset: 'hc',
        modules: [
          { pluginId: 'blog', mode: 'stream', limit: 5 },
          { pluginId: 'qa', mode: 'stream', limit: 5 },
          { pluginId: 'feed', mode: 'stream', limit: 5 },
        ],
      },
      'alice',
    )
    const manifest = await loadCommunityManifest(community.id)
    const modules = resolvePortalModules(manifest)
    const streams = await loadPortalStreams({
      community,
      viewer: bob,
      membership: (await getMembership(community.id, 'bob'))!,
      modules,
    })
    expect(streams.map((stream) => stream.pluginId).sort()).toEqual(['blog', 'feed', 'qa'])
    const blog = streams.find((stream) => stream.pluginId === 'blog')!
    expect(blog.items[0]).toMatchObject({
      title: '门户里的文章',
      href: `/c/${community.slug}/blog/${blog.items[0].id}?from=home`,
    })
    const qa = streams.find((stream) => stream.pluginId === 'qa')!
    expect(qa.items[0].answerCount).toBe(1)
    expect(qa.items[0].href).toContain('/qa/')
    const feed = streams.find((stream) => stream.pluginId === 'feed')!
    expect(feed.items[0].excerpt).toBe('动态正文')
  })

  it('only_places_visible_modules and unsupported_entry_keeps_normal_view', async () => {
    const space = await setup()
    await installPlugin(space.id, 'text-block')
    await savePortalConfig(space.id, { modules: [
      { id: 'intro', pluginId: 'text-block', mode: 'text' },
      { id: 'journal', pluginId: 'blog', mode: 'stream' },
    ] }, 'alice')
    const modules = resolvePortalModules(await loadCommunityManifest(space.id), ['journal'])
    const placements = ['intro', 'journal', 'missing'].map((moduleId, y) => ({ moduleId, x: 0, y, w: 4, h: 1, presentation: 'entry' as const }))
    expect(resolvePortalPlacements(placements, modules).map(({ placement }) => [placement.moduleId, placement.presentation])).toEqual([['intro', undefined]])
  })

  it('partitions repeated streams of the same plugin without repeating rows', async () => {
    const community = await setup()
    for (const title of ['第一篇', '第二篇', '第三篇']) {
      await createBlogPost({
        community,
        plugin: getPlugin('blog'),
        author: alice,
        title,
        body: '正文',
        media: [],
        visibility: 'members',
      })
    }
    await savePortalConfig(
      community.id,
      {
        preset: 'stream',
        modules: [
          { pluginId: 'blog', mode: 'stream', limit: 2 },
          { pluginId: 'blog', mode: 'stream', limit: 2 },
        ],
      },
      'alice',
    )
    const manifest = await loadCommunityManifest(community.id)
    const streams = await loadPortalStreams({
      community,
      viewer: alice,
      membership: await getMembership(community.id, 'alice'),
      modules: resolvePortalModules(manifest),
    })
    expect(streams).toHaveLength(2)
    expect(streams[0].items).toHaveLength(2)
    // The later block continues with the next unseen row, not a repeat.
    expect(streams[1].items).toHaveLength(1)
    const firstIds = new Set(streams[0].items.map((item) => item.id))
    expect(streams[1].items.every((item) => !firstIds.has(item.id))).toBe(true)
    // mobile_entry_does_not_reslice_blog: compose the layout after allocation, by ID.
    const modules = resolvePortalModules(manifest)
    const resolved = resolvePortalPlacements([1, 0].map((i, y) => ({
      moduleId: modules[i].id, x: 0, y, w: 4, h: 1, ...(i ? { presentation: 'entry' as const } : {}),
    })), modules)
    expect(resolved.map(({ module, placement }) => [module.id, module.mode, placement.presentation])).toEqual([
      [streams[1].moduleId, 'stream', 'entry'], [streams[0].moduleId, 'stream', undefined],
    ])
    expect(streams.find((item) => item.moduleId === resolved[1].module.id)?.items.map((item) => item.id)).toEqual([...firstIds])
    expect(streams.map((stream) => stream.moduleId)).toHaveLength(2)
  })

  it('never puts hidden items on the home stream', async () => {
    const community = await setup()
    const post = await createBlogPost({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      title: '隐藏的文章',
      body: '正文',
      media: [],
      visibility: 'members',
    })
    const raw = (await loadContent(community.id, 'blog')).find((item) => item.id === post.id)!
    await hideContent({
      community,
      item: raw,
      actor: alice,
      membership: await getMembership(community.id, 'alice'),
    })
    await savePortalConfig(
      community.id,
      { preset: 'stream', modules: [{ pluginId: 'blog', mode: 'stream', limit: 5 }] },
      'alice',
    )
    const manifest = await loadCommunityManifest(community.id)
    const streams = await loadPortalStreams({
      community,
      viewer: alice,
      membership: (await getMembership(community.id, 'alice'))!,
      modules: resolvePortalModules(manifest),
    })
    const blog = streams.find((stream) => stream.pluginId === 'blog')!
    expect(blog.items).toHaveLength(0)
  })
})

describe('portal templates', () => {
  it('exports and re-imports the portal config', async () => {
    const community = await setup()
    await savePortalConfig(
      community.id,
      {
        preset: 'grid',
        modules: [
          { pluginId: 'blog', mode: 'stream', limit: 4 },
          { pluginId: 'qa', mode: 'entry', limit: 5 },
        ],
      },
      'alice',
    )
    const template = await exportCommunityTemplate(community)
    expect(template.portal?.preset).toBe('grid')
    const parsed = parseTemplate(JSON.parse(JSON.stringify(template)))
    expect(parsed.portal?.preset).toBe('grid')
    expect(parsed.portal?.modules.map((module) => module.pluginId)).toEqual(['blog', 'qa'])
  })

  it('creates a community with the imported portal config', async () => {
    const parsed = parseTemplate({
      kind: 'hicomu-template',
      version: 1,
      id: 'grid-template',
      name: 'Grid',
      description: '',
      plugins: [
        { id: 'chat', config: {} },
        { id: 'invite-code', config: {} },
        { id: 'blog', config: {} },
        { id: 'qa', config: {} },
      ],
      layout: ['blog', 'qa'],
      theme: { primary: '#112233', bg: '#ffffff', surface: '#ffffff', text: '#111111', radius: 12 },
      joinPluginId: 'invite-code',
      portal: {
        preset: 'grid',
        modules: [
          { pluginId: 'blog', mode: 'stream', limit: 3 },
          { pluginId: 'qa', mode: 'stream', limit: 2 },
        ],
      },
    })
    const community = await createCommunity({
      owner: 'alice',
      name: 'Grid imported',
      slug: 'grid-imported',
      template: parsed,
    })
    const manifest = await loadCommunityManifest(community.id)
    expect(manifest.portal?.preset).toBe('grid')
    expect(manifest.layout).toEqual(['space-header', 'blog', 'qa'])
  })

  it('drops a portal whose plugins are not in the imported template', () => {
    const parsed = parseTemplate({
      kind: 'hicomu-template',
      version: 1,
      id: 'x',
      name: 'X',
      description: '',
      plugins: [{ id: 'chat', config: {} }, { id: 'invite-code', config: {} }],
      layout: ['chat'],
      theme: { primary: '#112233', bg: '#ffffff', surface: '#ffffff', text: '#111111', radius: 12 },
      joinPluginId: 'invite-code',
      portal: { preset: 'hc', modules: [{ pluginId: 'blog', mode: 'stream', limit: 5 }] },
    })
    expect(parsed.portal).toBeUndefined()
  })
})

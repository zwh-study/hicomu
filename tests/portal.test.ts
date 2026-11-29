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
} from '../lib/portal'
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
    expect(portal.modules).toEqual([
      { pluginId: 'blog', mode: 'stream', limit: 6 },
      // chat has no content stream; it is forced to entry and later excluded by the resolver
      { pluginId: 'chat', mode: 'entry', limit: 20 },
      // duplicate plugin folded into the first occurrence
      { pluginId: 'feed', mode: 'stream', limit: 1 },
    ])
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

  it('resolves legacy layout, appends unlisted plugins, removes chat and hidden modules', async () => {
    const community = await setup()
    const manifest = await loadCommunityManifest(community.id)
    const modules = resolvePortalModules(manifest)
    expect(modules.map((module) => [module.plugin.id, module.mode])).toEqual([
      ['feed', 'entry'],
      ['blog', 'entry'],
      ['qa', 'entry'],
    ])
    expect(resolvePortalModules(manifest, ['blog']).map((module) => module.plugin.id)).toEqual(['feed', 'qa'])
    expect(effectivePreset(manifest)).toBe('entry')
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
    expect(manifest.layout).toEqual(['blog', 'qa', 'feed', 'chat'])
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
    expect(manifest.layout).toEqual(['blog', 'qa'])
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

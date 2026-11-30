import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { createCommunity, getMembership } from '../lib/communities'
import { createContent } from '../lib/content'
import { getPlugin, officialPlugins } from '../lib/plugins/registry'
import { loadCommunityManifest } from '../lib/plugins/host'
import {
  MAX_TEMPLATE_BYTES,
  officialTemplateAsTemplate,
  officialTemplates,
  parseTemplate,
} from '../lib/templates'
import { exportCommunityTemplate } from '../lib/community-template'
import type { User } from '../lib/types'

let dir: string
let alice: User

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-templates-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  alice = (await findUser('alice'))!
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

function rawTemplate(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'hicomu-template',
    version: 1,
    id: 'custom',
    name: '自定义',
    description: '结构',
    plugins: [{ id: 'blog', config: { note: 'x' } }],
    layout: ['blog'],
    theme: { primary: '#112233', bg: '#ffffff', surface: '#ffffff', text: '#111111', radius: 12 },
    joinPluginId: 'open-join',
    ...overrides,
  }
}

describe('templates', () => {
  it('ships blog and Q&A official templates', () => {
    expect(officialTemplates.map((template) => template.id)).toEqual(['standard', 'blank', 'blog', 'qa', 'hc'])
  })

  it('creates the HC structure template with theme and portal', async () => {
    const community = await createCommunity({
      owner: 'alice',
      name: 'HC Test',
      slug: 'hc-template',
      templateId: 'hc',
    })
    expect(community.theme).toMatchObject({ primary: '#1a7f4b', bg: '#faf7f2', radius: 12 })
    expect(community.homeStyle).toBe('hc')
    const manifest = await loadCommunityManifest(community.id)
    expect(manifest.plugins.map((plugin) => plugin.id).sort()).toEqual(
      expect.arrayContaining(['blog', 'chat', 'invite-code', 'programs', 'qa', 'space-header']),
    )
    expect(manifest.portal?.modules.map((module) => [module.pluginId, module.mode])).toEqual([
      ['space-header', 'header'],
      ['blog', 'stream'],
      ['qa', 'stream'],
      ['blog', 'stream'],
      ['programs', 'stream'],
      ['blog', 'stream'],
      ['chat', 'chat'],
    ])
  })

  it('normalizes an imported template: adds core chat and the chosen join plugin', () => {
    const parsed = parseTemplate(
      rawTemplate({ plugins: [{ id: 'blog', config: {} }, { id: 'open-join', config: {} }] }),
    )
    expect(parsed.plugins.map((plugin) => plugin.id)).toEqual(['chat', 'blog', 'open-join'])
    expect(parsed.joinPluginId).toBe('open-join')
    expect(parsed.theme.primary).toBe('#112233')
  })

  it('adds invite-code when the template has no join plugin', () => {
    const parsed = parseTemplate(rawTemplate({ plugins: [{ id: 'feed', config: {} }], joinPluginId: '' }))
    expect(parsed.plugins.map((plugin) => plugin.id)).toEqual(['chat', 'feed', 'invite-code'])
    expect(parsed.joinPluginId).toBe('invite-code')
  })

  it('rejects unknown plugins, bad themes, and oversized templates', () => {
    expect(() => parseTemplate(rawTemplate({ plugins: [{ id: 'nope', config: {} }] }))).toThrow('invalid_template')
    expect(() =>
      parseTemplate(rawTemplate({ theme: { primary: 'red', bg: '#ffffff', surface: '#ffffff', text: '#111111', radius: 12 } })),
    ).toThrow('invalid_template')
    expect(() => parseTemplate(rawTemplate({ description: 'x'.repeat(MAX_TEMPLATE_BYTES) }))).toThrow(
      'template_too_large',
    )
    expect(() => parseTemplate({ kind: 'other' })).toThrow('invalid_template')
  })

  it('creates a community from an imported template', async () => {
    const parsed = parseTemplate(
      rawTemplate({ plugins: [{ id: 'blog', config: { note: 'x' } }, { id: 'invite-code', config: {} }] }),
    )
    const community = await createCommunity({
      owner: 'alice',
      name: 'Imported',
      slug: 'imported-template',
      template: parsed,
    })
    const manifest = await loadCommunityManifest(community.id)
    expect(manifest.theme.primary).toBe('#112233')
    expect(manifest.plugins.find((plugin) => plugin.id === 'blog')?.config).toEqual({ note: 'x' })
    expect(manifest.joinPluginId).toBe('invite-code')
    expect(community.templateId).toBe('custom')
  })

  it('exports structure without content, members, or media', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Export', slug: 'export-test' })
    await createContent({
      community,
      plugin: getPlugin('feed'),
      author: alice,
      body: '这段正文绝不能出现在模板里',
      media: [],
      anonymous: false,
      visibility: 'members',
    })
    const template = await exportCommunityTemplate(community)
    const serialized = JSON.stringify(template)
    expect(serialized).not.toContain('这段正文绝不能出现在模板里')
    expect(serialized).not.toContain('members')
    expect(template.plugins.map((plugin) => plugin.id)).toContain('feed')
    expect(template.theme).toEqual(community.theme)
    expect(template.kind).toBe('hicomu-template')
  })

  it('round-trips an exported official template back through the parser', async () => {
    const community = await createCommunity({
      owner: 'alice',
      name: 'Round trip',
      slug: 'round-trip',
      template: officialTemplateAsTemplate('blog'),
    })
    expect((await getMembership(community.id, 'alice'))?.role).toBe('owner')
    const template = await exportCommunityTemplate(community)
    const parsed = parseTemplate(JSON.parse(JSON.stringify(template)))
    expect(parsed.plugins.map((plugin) => plugin.id)).toEqual([
      'space-header',
      'invite-code',
      'chat',
      'feed',
      'blog',
    ])
    expect(parsed.layout).toEqual(['space-header', 'chat', 'feed', 'blog'])
    // Every id in an exported template is still an official plugin.
    expect(parsed.plugins.every((plugin) => officialPlugins[plugin.id])).toBe(true)
  })
})

import { officialPlugins } from './plugins/registry'
import { parsePortalConfig } from './portal-config'
import { DEFAULT_THEME } from './theme'
import type { PortalConfig, Theme } from './types'

/**
 * Templates carry structure only: plugins + configs + layout + theme. Never members,
 * content, media, or private data — "怎么搭" travels, "你们聊了什么" does not.
 */
export interface TemplatePlugin {
  id: string
  config: Record<string, unknown>
}

export interface Template {
  kind: 'hicomu-template'
  version: 1
  id: string
  name: string
  description: string
  plugins: TemplatePlugin[]
  layout: string[]
  theme: Theme
  joinPluginId: string
  /** Optional M2.6 home form; absent means the entry list derived from `layout`. */
  portal?: PortalConfig
}

export interface CommunityTemplate {
  id: string
  name: string
  description: string
  pluginIds: string[]
  layout: string[]
}

export const officialTemplates: CommunityTemplate[] = [
  {
    id: 'standard',
    name: '标准社区',
    description: '群聊 + 动态',
    pluginIds: ['invite-code', 'chat', 'feed'],
    layout: ['chat', 'feed'],
  },
  {
    id: 'blank',
    name: '空白社区',
    description: '只有群聊，其他插件之后再加',
    pluginIds: ['invite-code', 'chat'],
    layout: ['chat'],
  },
  {
    id: 'blog',
    name: '博客社区',
    description: '群聊 + 动态 + 博客',
    pluginIds: ['invite-code', 'chat', 'feed', 'blog'],
    layout: ['chat', 'feed', 'blog'],
  },
  {
    id: 'qa',
    name: '问答社区',
    description: '群聊 + 动态 + 问答',
    pluginIds: ['invite-code', 'chat', 'feed', 'qa'],
    layout: ['chat', 'feed', 'qa'],
  },
]

export function getOfficialTemplate(id: string | undefined): CommunityTemplate {
  return officialTemplates.find((template) => template.id === id) ?? officialTemplates[0]
}

const HEX = /^#[0-9a-fA-F]{6}$/
const PLUGIN_ID_RE = /^[a-z0-9-]{1,32}$/
const MAX_PLUGINS = 30
const MAX_LAYOUT = 30
const MAX_CONFIG_BYTES = 16 * 1024
export const MAX_TEMPLATE_BYTES = 64 * 1024

function isJoinPlugin(pluginId: string): boolean {
  const plugin = officialPlugins[pluginId]
  return Boolean(plugin?.surfaces.some((surface) => surface.type === 'join'))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseTheme(raw: unknown): Theme {
  if (!isRecord(raw)) throw new Error('invalid_template')
  const { primary, bg, surface, text, radius } = raw
  if (
    typeof primary !== 'string' || !HEX.test(primary) ||
    typeof bg !== 'string' || !HEX.test(bg) ||
    typeof surface !== 'string' || !HEX.test(surface) ||
    typeof text !== 'string' || !HEX.test(text) ||
    typeof radius !== 'number' || !Number.isFinite(radius) || radius < 0 || radius > 40
  ) {
    throw new Error('invalid_template')
  }
  return { primary, bg, surface, text, radius }
}

/**
 * Validate and normalize an imported template. Unknown plugin ids and malformed themes
 * fail the whole import (no partial template). Core chat and exactly one usable join
 * plugin are added if the file omits them, so an imported community is always reachable.
 */
export function parseTemplate(raw: unknown): Template {
  let serialized: string
  try {
    serialized = JSON.stringify(raw)
  } catch {
    throw new Error('invalid_template')
  }
  if (!serialized || serialized.length > MAX_TEMPLATE_BYTES) throw new Error('template_too_large')
  if (!isRecord(raw) || raw.kind !== 'hicomu-template' || raw.version !== 1) {
    throw new Error('invalid_template')
  }

  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '导入的社区'
  const description = typeof raw.description === 'string' ? raw.description.trim().slice(0, 300) : ''
  const id =
    typeof raw.id === 'string' && /^[a-z0-9-]{1,48}$/.test(raw.id) ? raw.id : 'imported'

  if (!Array.isArray(raw.plugins) || raw.plugins.length > MAX_PLUGINS) throw new Error('invalid_template')
  const plugins: TemplatePlugin[] = []
  for (const entry of raw.plugins) {
    if (!isRecord(entry)) throw new Error('invalid_template')
    const pluginId = entry.id
    if (typeof pluginId !== 'string' || !PLUGIN_ID_RE.test(pluginId) || !officialPlugins[pluginId]) {
      throw new Error('invalid_template')
    }
    if (plugins.some((plugin) => plugin.id === pluginId)) continue
    const config = entry.config ?? {}
    if (!isRecord(config)) throw new Error('invalid_template')
    let configSize = 0
    try {
      configSize = JSON.stringify(config).length
    } catch {
      throw new Error('invalid_template')
    }
    if (configSize > MAX_CONFIG_BYTES) throw new Error('invalid_template')
    plugins.push({ id: pluginId, config })
  }

  if (!plugins.some((plugin) => plugin.id === 'chat')) plugins.unshift({ id: 'chat', config: {} })

  let joinPluginId = typeof raw.joinPluginId === 'string' ? raw.joinPluginId : ''
  if (!joinPluginId || !plugins.some((plugin) => plugin.id === joinPluginId) || !isJoinPlugin(joinPluginId)) {
    joinPluginId = plugins.find((plugin) => isJoinPlugin(plugin.id))?.id ?? ''
  }
  if (!joinPluginId) {
    joinPluginId = 'invite-code'
    if (!plugins.some((plugin) => plugin.id === 'invite-code')) {
      plugins.push({ id: 'invite-code', config: {} })
    }
  }

  const layoutSource = Array.isArray(raw.layout) ? raw.layout : plugins.map((plugin) => plugin.id)
  const layout: string[] = []
  for (const entry of layoutSource) {
    if (typeof entry !== 'string') continue
    if (!plugins.some((plugin) => plugin.id === entry)) continue
    if (!layout.includes(entry)) layout.push(entry)
    if (layout.length >= MAX_LAYOUT) break
  }

  // M2.6 home form. A portal that references a plugin the template does not install is
  // dropped back to the entry list rather than creating an empty home.
  let portal: PortalConfig | undefined
  if (raw.portal !== undefined) {
    try {
      portal = parsePortalConfig(raw.portal)
    } catch {
      throw new Error('invalid_template')
    }
    const installed = new Set(plugins.map((plugin) => plugin.id))
    portal.modules = portal.modules.filter((module) => installed.has(module.pluginId))
    if (portal.modules.length === 0) portal = undefined
  }
  const finalLayout = portal
    ? [...new Set([...portal.modules.map((module) => module.pluginId), ...layout])].slice(0, MAX_LAYOUT)
    : layout

  return {
    kind: 'hicomu-template',
    version: 1,
    id,
    name: name || '导入的社区',
    description,
    plugins,
    layout: finalLayout,
    theme: parseTheme(raw.theme),
    joinPluginId,
    ...(portal ? { portal } : {}),
  }
}

export function officialTemplateAsTemplate(id: string | undefined): Template {
  const template = getOfficialTemplate(id)
  return {
    kind: 'hicomu-template',
    version: 1,
    id: template.id,
    name: template.name,
    description: template.description,
    plugins: template.pluginIds.map((pluginId) => ({ id: pluginId, config: {} })),
    layout: [...template.layout],
    theme: DEFAULT_THEME,
    joinPluginId: 'invite-code',
  }
}

import { officialPlugins } from './plugins/registry'
import type { PluginManifest, PortalConfig, PortalPreset, SpaceManifest } from './types'

/**
 * Pure community-home configuration rules. Kept apart from `lib/portal.ts` so templates
 * can validate `portal` without dragging in the host/content layers (and without a
 * circular import through communities).
 */

export const PORTAL_PRESETS: PortalPreset[] = ['entry', 'stream', 'grid', 'hc']
export const DEFAULT_PORTAL_LIMIT = 5
export const MAX_PORTAL_LIMIT = 20
export const MAX_PORTAL_MODULES = 30

const PLUGIN_ID_RE = /^[a-z0-9-]{1,32}$/
const STREAM_PLUGIN_IDS = new Set(['feed', 'blog', 'qa'])

export function isPortalPreset(value: unknown): value is PortalPreset {
  return value === 'entry' || value === 'stream' || value === 'grid' || value === 'hc'
}

function clampLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_PORTAL_LIMIT
  return Math.max(1, Math.min(MAX_PORTAL_LIMIT, Math.floor(value)))
}

function isStreamPlugin(pluginId: string): boolean {
  return STREAM_PLUGIN_IDS.has(pluginId)
}

function hasHomeModule(plugin: PluginManifest): boolean {
  return plugin.surfaces.some((surface) => surface.type === 'home-module')
}

/**
 * Strict parser for writes. Unknown plugin ids and malformed modules fail the whole
 * config instead of producing a half-valid home. Duplicate plugin ids are folded into
 * the first occurrence (v1: one module per plugin).
 */
export function parsePortalConfig(raw: unknown): PortalConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid_portal')
  const candidate = raw as { preset?: unknown; modules?: unknown }
  if (!isPortalPreset(candidate.preset)) throw new Error('invalid_portal')
  if (!Array.isArray(candidate.modules) || candidate.modules.length > MAX_PORTAL_MODULES) {
    throw new Error('invalid_portal')
  }

  const modules: PortalConfig['modules'] = []
  const seen = new Set<string>()
  for (const entry of candidate.modules) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('invalid_portal')
    const module = entry as { pluginId?: unknown; mode?: unknown; limit?: unknown }
    if (typeof module.pluginId !== 'string' || !PLUGIN_ID_RE.test(module.pluginId)) {
      throw new Error('invalid_portal')
    }
    if (!officialPlugins[module.pluginId] || !hasHomeModule(officialPlugins[module.pluginId])) {
      throw new Error('invalid_portal')
    }
    if (seen.has(module.pluginId)) continue
    seen.add(module.pluginId)
    const mode = module.mode === 'stream' && isStreamPlugin(module.pluginId) ? 'stream' : 'entry'
    modules.push({ pluginId: module.pluginId, mode, limit: clampLimit(module.limit) })
  }
  return { preset: candidate.preset, modules }
}

/** Tolerant loader for manifests: a bad saved config falls back to the entry list. */
export function normalizePortalConfig(raw: unknown): PortalConfig | null {
  try {
    return parsePortalConfig(raw)
  } catch {
    return null
  }
}

export interface ResolvedPortalModule {
  plugin: PluginManifest
  mode: 'entry' | 'stream'
  limit: number
}

/**
 * Effective modules for a member's home: installed + enabled + home-module plugins,
 * ordered by the portal config (or legacy `layout`), with chat removed (it is pinned),
 * viewer-hidden modules removed, and unlisted modules trailing as entry links.
 */
export function resolvePortalModules(
  manifest: SpaceManifest,
  hiddenModules: string[] = [],
): ResolvedPortalModule[] {
  const enabled = new Map(
    manifest.plugins
      .filter((install) => install.enabled)
      .map((install) => [install.id, install] as const),
  )
  const hidden = new Set(hiddenModules)
  const source = manifest.portal?.modules ?? manifest.layout.map((pluginId) => ({
    pluginId,
    mode: 'entry' as const,
    limit: DEFAULT_PORTAL_LIMIT,
  }))
  const seen = new Set<string>()
  const out: ResolvedPortalModule[] = []

  const push = (pluginId: string, mode: 'entry' | 'stream', limit: number): void => {
    if (seen.has(pluginId) || hidden.has(pluginId)) return
    seen.add(pluginId)
    // Chat's home-module surface exists only as metadata; the portal pins it separately.
    if (pluginId === 'chat') return
    const install = enabled.get(pluginId)
    const plugin = install ? officialPlugins[pluginId] : undefined
    if (!plugin || !hasHomeModule(plugin)) return
    const effectiveMode = mode === 'stream' && isStreamPlugin(pluginId) ? 'stream' : 'entry'
    out.push({ plugin, mode: effectiveMode, limit: clampLimit(limit) })
  }

  for (const module of source) push(module.pluginId, module.mode, module.limit)
  // A newly installed plugin should not disappear just because the owner has not edited
  // the structured config yet.
  for (const install of manifest.plugins) {
    if (install.enabled) push(install.id, 'entry', DEFAULT_PORTAL_LIMIT)
  }
  return out
}

export function effectivePreset(manifest: SpaceManifest): PortalPreset {
  return manifest.portal?.preset ?? 'entry'
}

export function layoutFromPortal(portal: PortalConfig): string[] {
  return [...new Set(portal.modules.map((module) => module.pluginId))]
}

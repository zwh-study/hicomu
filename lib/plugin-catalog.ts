import { officialPlugins } from './plugins/registry'
import type { PluginManifest, SpaceKind } from './types'

/**
 * Custom authored plugin ids are deliberately recognisable from the id alone. The pure
 * portal parser (shared with the client editor) can then accept a module id without
 * importing the server-side plugin registry; renderers still require a resolved manifest
 * and an enabled install, so an unknown id simply never appears.
 */
export const COMMUNITY_PLUGIN_ID_RE = /^cp-[a-f0-9]{12}$/

export function isCommunityPluginId(pluginId: string): boolean {
  return COMMUNITY_PLUGIN_ID_RE.test(pluginId)
}

/**
 * One source of truth for which official module plugins a kind of Space may host.
 * Both homes and communities may additionally host custom (`cp-*`) plugins.
 */
export const HOME_PLUGIN_IDS = ['space-header', 'blog', 'text-block', 'image-block', 'music'] as const
export const EXPLORE_PLUGIN_IDS = [
  'communities',
  'blog',
  'qa',
  'programs',
  'feed',
  'explore',
  'text-block',
  'image-block',
  'music',
] as const

const HOME_SET = new Set<string>(HOME_PLUGIN_IDS)
const EXPLORE_SET = new Set<string>(EXPLORE_PLUGIN_IDS)

export function isHomePlugin(pluginId: string): boolean {
  return HOME_SET.has(pluginId) || isCommunityPluginId(pluginId)
}

export function isExplorePlugin(pluginId: string): boolean {
  return EXPLORE_SET.has(pluginId) || isCommunityPluginId(pluginId)
}

function hasHomePlaceableSurface(plugin: PluginManifest): boolean {
  return plugin.surfaces.some(
    (surface) => surface.type === 'home-module' || surface.type === 'home-widget',
  )
}

/** Every module-capable plugin a Space kind may place. */
export function moduleCatalogFor(
  kind: SpaceKind,
  customPlugins: PluginManifest[] = [],
): PluginManifest[] {
  if (kind === 'explore') {
    const official = EXPLORE_PLUGIN_IDS.flatMap((id) => {
      const plugin = officialPlugins[id]
      return plugin ? [plugin] : []
    })
    const seen = new Set(official.map((plugin) => plugin.id))
    const custom = customPlugins.filter(
      (plugin) =>
        !seen.has(plugin.id) &&
        plugin.kind === 'community' &&
        hasHomePlaceableSurface(plugin) &&
        !plugin.surfaces.some((surface) => surface.type === 'join'),
    )
    return [...official, ...custom]
  }
  if (kind === 'home') {
    const official = HOME_PLUGIN_IDS.flatMap((id) => {
      const plugin = officialPlugins[id]
      return plugin ? [plugin] : []
    })
    const seen = new Set(official.map((plugin) => plugin.id))
    const custom = customPlugins.filter(
      (plugin) =>
        !seen.has(plugin.id) &&
        plugin.kind === 'community' &&
        hasHomePlaceableSurface(plugin) &&
        !plugin.surfaces.some((surface) => surface.type === 'join'),
    )
    return [...official, ...custom]
  }
  const official = Object.values(officialPlugins).filter(
    (plugin) =>
      plugin.kind === 'official' &&
      plugin.surfaces.some((surface) => surface.type === 'home-module') &&
      !plugin.surfaces.some((surface) => surface.type === 'join') &&
      plugin.id !== 'explore' &&
      plugin.id !== 'communities',
  )
  const seen = new Set(official.map((plugin) => plugin.id))
  const custom = customPlugins.filter(
    (plugin) =>
      !seen.has(plugin.id) &&
      plugin.kind === 'community' &&
      hasHomePlaceableSurface(plugin) &&
      !plugin.surfaces.some((surface) => surface.type === 'join'),
  )
  return [...official, ...custom]
}

export function isModulePluginAllowed(kind: SpaceKind, pluginId: string): boolean {
  // Custom authored plugins are placeable across communities, homes, and the site explore space.
  if (isCommunityPluginId(pluginId)) return true
  return moduleCatalogFor(kind).some((plugin) => plugin.id === pluginId)
}

import { officialPlugins } from './plugins/registry'
import type { PluginManifest, SpaceKind } from './types'

/**
 * One source of truth for which module plugins a kind of Space may host.
 *
 * Communities and homes predate the site explore space; the explore feed is site-wide
 * and must never leak into a community/home palette (and community plugins must not be
 * installable on explore). The layout studio and the server save path both use this.
 */
export const HOME_PLUGIN_IDS = ['space-header', 'blog', 'text-block', 'image-block', 'music'] as const
export const EXPLORE_PLUGIN_IDS = ['explore', 'text-block', 'image-block', 'music'] as const

const HOME_SET = new Set<string>(HOME_PLUGIN_IDS)
const EXPLORE_SET = new Set<string>(EXPLORE_PLUGIN_IDS)

export function isHomePlugin(pluginId: string): boolean {
  return HOME_SET.has(pluginId)
}

export function isExplorePlugin(pluginId: string): boolean {
  return EXPLORE_SET.has(pluginId)
}

/** Every module-capable plugin a Space kind may place. */
export function moduleCatalogFor(kind: SpaceKind): PluginManifest[] {
  if (kind === 'home') {
    return HOME_PLUGIN_IDS.flatMap((id) => {
      const plugin = officialPlugins[id]
      return plugin ? [plugin] : []
    })
  }
  if (kind === 'explore') {
    return EXPLORE_PLUGIN_IDS.flatMap((id) => {
      const plugin = officialPlugins[id]
      return plugin ? [plugin] : []
    })
  }
  return Object.values(officialPlugins).filter(
    (plugin) =>
      plugin.kind === 'official' &&
      plugin.surfaces.some((surface) => surface.type === 'home-module') &&
      !plugin.surfaces.some((surface) => surface.type === 'join') &&
      plugin.id !== 'explore',
  )
}

export function isModulePluginAllowed(kind: SpaceKind, pluginId: string): boolean {
  return moduleCatalogFor(kind).some((plugin) => plugin.id === pluginId)
}

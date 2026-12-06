import { officialPlugins } from './plugins/registry'
import type { PluginManifest, SpaceKind } from './types'

/**
 * Community-authored plugin ids are deliberately recognisable from the id alone. The
 * pure portal parser (shared with the client editor) can then accept a module id without
 * importing the server-side plugin registry; renderers still require a resolved manifest
 * and an enabled install, so an unknown id simply never appears.
 */
export const COMMUNITY_PLUGIN_ID_RE = /^cp-[a-f0-9]{12}$/

export function isCommunityPluginId(pluginId: string): boolean {
  return COMMUNITY_PLUGIN_ID_RE.test(pluginId)
}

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
export function moduleCatalogFor(
  kind: SpaceKind,
  communityPlugins: PluginManifest[] = [],
): PluginManifest[] {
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
  const official = Object.values(officialPlugins).filter(
    (plugin) =>
      plugin.kind === 'official' &&
      plugin.surfaces.some((surface) => surface.type === 'home-module') &&
      !plugin.surfaces.some((surface) => surface.type === 'join') &&
      plugin.id !== 'explore',
  )
  const seen = new Set(official.map((plugin) => plugin.id))
  const community = communityPlugins.filter(
    (plugin) =>
      !seen.has(plugin.id) &&
      plugin.kind === 'community' &&
      plugin.surfaces.some((surface) => surface.type === 'home-module') &&
      !plugin.surfaces.some((surface) => surface.type === 'join'),
  )
  return [...official, ...community]
}

export function isModulePluginAllowed(kind: SpaceKind, pluginId: string): boolean {
  // Community plugins are only placeable in communities. The parser is pure, so it can
  // recognise the id shape without a registry read; renderers drop it unless installed.
  if (kind === 'community' && isCommunityPluginId(pluginId)) return true
  return moduleCatalogFor(kind).some((plugin) => plugin.id === pluginId)
}

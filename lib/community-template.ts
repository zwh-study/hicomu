import { loadCommunityManifest } from './plugins/host'
import { officialPlugins } from './plugins/registry'
import type { Space } from './types'
import type { Template } from './templates'

/**
 * Export a community's structure. Deliberately only reads the manifest and the space's
 * own theme/name — membership, content, media, invites, and DMs never enter a template.
 */
export async function exportCommunityTemplate(space: Space): Promise<Template> {
  const manifest = await loadCommunityManifest(space.id)
  const plugins = manifest.plugins
    .filter((install) => officialPlugins[install.id])
    .map((install) => ({ id: install.id, config: install.config }))
  const ids = new Set(plugins.map((plugin) => plugin.id))
  const layout = manifest.layout.filter((pluginId) => ids.has(pluginId))
  const joinPluginId =
    manifest.joinPluginId && ids.has(manifest.joinPluginId) ? manifest.joinPluginId : 'invite-code'
  if (!ids.has(joinPluginId)) {
    plugins.push({ id: joinPluginId, config: {} })
  }
  return {
    kind: 'hicomu-template',
    version: 1,
    id: space.templateId || 'custom',
    name: space.name,
    description: space.intro,
    plugins,
    layout: layout.length > 0 ? layout : [...ids],
    theme: space.theme,
    joinPluginId,
    ...(manifest.portal ? { portal: manifest.portal } : {}),
    ...(space.homeStyle ? { homeStyle: space.homeStyle } : {}),
  }
}

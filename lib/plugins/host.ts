import { DEFAULT_THEME } from '../communities'
import { p } from '../paths'
import { readJson, withLock, writeJsonAtomic } from '../store'
import { getPlugin, officialPlugins } from './registry'
import type { CommunityManifest, PluginInstall, PluginManifest } from '../types'

export async function loadCommunityManifest(communityId: string): Promise<CommunityManifest> {
  return readJson<CommunityManifest>(p.communityManifest(communityId), {
    plugins: [],
    layout: [],
    visibility: 'private',
    theme: DEFAULT_THEME,
  })
}

export async function saveCommunityManifest(communityId: string, manifest: CommunityManifest): Promise<void> {
  await writeJsonAtomic(p.communityManifest(communityId), manifest)
}

export function joinPluginId(manifest: CommunityManifest): string {
  const install = manifest.plugins.find((item) => {
    // Skip installs that no longer exist in the registry: an orphaned id must not
    // shadow a working join plugin (or turn `no_join_plugin` into `unknown_plugin`).
    const plugin = officialPlugins[item.id]
    return item.enabled && !!plugin && plugin.surfaces.some((surface) => surface.type === 'join')
  })
  if (!install) throw new Error('no_join_plugin')
  return install.id
}

export async function getEnabledPlugins(communityId: string): Promise<PluginManifest[]> {
  const manifest = await loadCommunityManifest(communityId)
  return manifest.plugins.filter((install) => install.enabled).map((install) => getPlugin(install.id))
}

export interface InstalledPluginState {
  plugin: PluginManifest
  enabled: boolean
}

export async function getInstalledPluginStates(communityId: string): Promise<InstalledPluginState[]> {
  const manifest = await loadCommunityManifest(communityId)
  return manifest.plugins.map((install) => ({ plugin: getPlugin(install.id), enabled: install.enabled }))
}

export async function assertPluginEnabled(communityId: string, pluginId: string): Promise<PluginManifest> {
  const manifest = await loadCommunityManifest(communityId)
  const install = manifest.plugins.find((item) => item.id === pluginId && item.enabled)
  if (!install) throw new Error('plugin_disabled')
  return getPlugin(pluginId)
}

export async function installPlugin(communityId: string, pluginId: string): Promise<void> {
  const plugin = getPlugin(pluginId)
  await withLock(p.communityManifest(communityId), async () => {
    const manifest = await loadCommunityManifest(communityId)
    let changed = false
    if (!manifest.plugins.some((item) => item.id === pluginId)) {
      const install: PluginInstall = { id: pluginId, version: plugin.version, enabled: true, config: {} }
      manifest.plugins.push(install)
      changed = true
    }
    // Repair path: an install that exists but lost its layout entry still gets restored.
    if (!manifest.layout.includes(pluginId)) {
      manifest.layout.push(pluginId)
      changed = true
    }
    if (changed) await saveCommunityManifest(communityId, manifest)
  })
}

export async function setPluginEnabled(communityId: string, pluginId: string, enabled: boolean): Promise<void> {
  const plugin = getPlugin(pluginId)
  if (plugin.core && !enabled) throw new Error('core_plugin')
  await withLock(p.communityManifest(communityId), async () => {
    const manifest = await loadCommunityManifest(communityId)
    const install = manifest.plugins.find((item) => item.id === pluginId)
    if (!install) throw new Error('plugin_not_installed')
    install.enabled = enabled
    await saveCommunityManifest(communityId, manifest)
  })
}

export async function updatePluginConfig(
  communityId: string,
  pluginId: string,
  config: Record<string, unknown>,
): Promise<void> {
  getPlugin(pluginId)
  await withLock(p.communityManifest(communityId), async () => {
    const manifest = await loadCommunityManifest(communityId)
    const install = manifest.plugins.find((item) => item.id === pluginId)
    if (!install) throw new Error('plugin_not_installed')
    install.config = config
    await saveCommunityManifest(communityId, manifest)
  })
}

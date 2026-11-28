import { DEFAULT_THEME } from '../communities'
import { p } from '../paths'
import { readJson, withLock, writeJsonAtomic } from '../store'
import { getPlugin, officialPlugins } from './registry'
import type { SpaceManifest, PluginInstall, PluginManifest } from '../types'

export async function loadCommunityManifest(spaceId: string): Promise<SpaceManifest> {
  return readJson<SpaceManifest>(p.spaceManifest(spaceId), {
    plugins: [],
    layout: [],
    visibility: 'private',
    theme: DEFAULT_THEME,
  })
}

export async function saveCommunityManifest(spaceId: string, manifest: SpaceManifest): Promise<void> {
  await writeJsonAtomic(p.spaceManifest(spaceId), manifest)
}

export function joinPluginId(manifest: SpaceManifest): string {
  const install = manifest.plugins.find((item) => {
    // Skip installs that no longer exist in the registry: an orphaned id must not
    // shadow a working join plugin (or turn `no_join_plugin` into `unknown_plugin`).
    const plugin = officialPlugins[item.id]
    return item.enabled && !!plugin && plugin.surfaces.some((surface) => surface.type === 'join')
  })
  if (!install) throw new Error('no_join_plugin')
  return install.id
}

export async function getEnabledPlugins(spaceId: string): Promise<PluginManifest[]> {
  const manifest = await loadCommunityManifest(spaceId)
  return manifest.plugins.filter((install) => install.enabled).map((install) => getPlugin(install.id))
}

export interface InstalledPluginState {
  plugin: PluginManifest
  enabled: boolean
}

export async function getInstalledPluginStates(spaceId: string): Promise<InstalledPluginState[]> {
  const manifest = await loadCommunityManifest(spaceId)
  return manifest.plugins.map((install) => ({ plugin: getPlugin(install.id), enabled: install.enabled }))
}

export async function assertPluginEnabled(spaceId: string, pluginId: string): Promise<PluginManifest> {
  const manifest = await loadCommunityManifest(spaceId)
  const install = manifest.plugins.find((item) => item.id === pluginId && item.enabled)
  if (!install) throw new Error('plugin_disabled')
  return getPlugin(pluginId)
}

export async function installPlugin(spaceId: string, pluginId: string): Promise<void> {
  const plugin = getPlugin(pluginId)
  await withLock(p.spaceManifest(spaceId), async () => {
    const manifest = await loadCommunityManifest(spaceId)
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
    if (changed) await saveCommunityManifest(spaceId, manifest)
  })
}

export async function setPluginEnabled(spaceId: string, pluginId: string, enabled: boolean): Promise<void> {
  const plugin = getPlugin(pluginId)
  if (plugin.core && !enabled) throw new Error('core_plugin')
  await withLock(p.spaceManifest(spaceId), async () => {
    const manifest = await loadCommunityManifest(spaceId)
    const install = manifest.plugins.find((item) => item.id === pluginId)
    if (!install) throw new Error('plugin_not_installed')
    install.enabled = enabled
    await saveCommunityManifest(spaceId, manifest)
  })
}

export async function updatePluginConfig(
  spaceId: string,
  pluginId: string,
  config: Record<string, unknown>,
): Promise<void> {
  getPlugin(pluginId)
  await withLock(p.spaceManifest(spaceId), async () => {
    const manifest = await loadCommunityManifest(spaceId)
    const install = manifest.plugins.find((item) => item.id === pluginId)
    if (!install) throw new Error('plugin_not_installed')
    install.config = config
    await saveCommunityManifest(spaceId, manifest)
  })
}

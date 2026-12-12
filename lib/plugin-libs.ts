import { promises as fs } from 'node:fs'
import path from 'node:path'
import { PLUGIN_LIB_CATALOG, isPluginLibId } from './community-plugin-shared'
import type { PluginLibId } from './types'

/**
 * Loads locally hosted plugin runtime libraries from `public/plugin-libs/`.
 * Libraries are inlined into the opaque-origin iframe's `srcdoc` so plugins stay
 * completely offline-ready and never require external CDN requests.
 */

const cache = new Map<string, { mtimeMs: number; size: number; source: string }>()

export function pluginLibsDir(): string {
  return path.join(process.cwd(), 'public', 'plugin-libs')
}

export async function loadPluginLibSource(libId: PluginLibId): Promise<string | null> {
  if (!isPluginLibId(libId)) return null
  const meta = PLUGIN_LIB_CATALOG[libId]
  const file = path.join(pluginLibsDir(), meta.file)
  try {
    const stat = await fs.stat(file)
    const hit = cache.get(file)
    if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.source
    const source = await fs.readFile(file, 'utf8')
    cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, source })
    return source
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function loadPluginLibSources(libs: readonly PluginLibId[] | undefined): Promise<string[]> {
  if (!libs || libs.length === 0) return []
  const sources: string[] = []
  for (const id of libs) {
    const src = await loadPluginLibSource(id)
    if (src) sources.push(src)
  }
  return sources
}

export async function listAvailablePluginLibs(): Promise<
  Array<{ id: PluginLibId; name: string; globalName: string; description: string; installed: boolean }>
> {
  const out = []
  for (const meta of Object.values(PLUGIN_LIB_CATALOG)) {
    const src = await loadPluginLibSource(meta.id)
    out.push({
      id: meta.id,
      name: meta.name,
      globalName: meta.globalName,
      description: meta.description,
      installed: Boolean(src),
    })
  }
  return out
}

import { getSpaceById } from './communities'
import type { Space } from './types'

/**
 * Plugins a home may host live in `plugin-catalog.ts` (shared with the site explore
 * space). Re-exported here so existing callers keep their import path.
 */
export { HOME_PLUGIN_IDS, isHomePlugin } from './plugin-catalog'

/** Resolve a Space by id and require `kind: 'home'` (a home id never doubles as a community). */
export async function getHomeById(id: string): Promise<Space | null> {
  const space = await getSpaceById(id)
  return space?.kind === 'home' ? space : null
}

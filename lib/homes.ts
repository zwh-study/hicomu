import { getSpaceById } from './communities'
import type { Space } from './types'

/**
 * Plugins a home may host: the personal blog, the owner-edited fixed text, image and
 * music blocks, and the space header. Feed/Q&A are community surfaces and stay out
 * until a home-specific version has a reason to exist.
 */
export const HOME_PLUGIN_IDS = ['space-header', 'blog', 'text-block', 'image-block', 'music'] as const

export function isHomePlugin(pluginId: string): boolean {
  return (HOME_PLUGIN_IDS as readonly string[]).includes(pluginId)
}

/** Resolve a Space by id and require `kind: 'home'` (a home id never doubles as a community). */
export async function getHomeById(id: string): Promise<Space | null> {
  const space = await getSpaceById(id)
  return space?.kind === 'home' ? space : null
}

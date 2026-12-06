import type { Permission } from './types'

/**
 * Constants shared by the server registry and the browser authoring/sandbox code.
 * Keep this file free of Node imports: `lib/community-plugins.ts` (server) re-exports
 * these, and client components import them directly.
 */

export const COMMUNITY_PLUGIN_ID_RE = /^cp-[a-f0-9]{12}$/
export const COMMUNITY_PLUGIN_VERSION_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/
/** One submitted HTML document. */
export const COMMUNITY_PLUGIN_CODE_MAX = 512 * 1024
/** Declared storage ceiling for a community plugin inside one space. */
export const COMMUNITY_PLUGIN_STORAGE_BYTES = 5 * 1024 * 1024

export const COMMUNITY_PLUGIN_NAME_MAX = 40
export const COMMUNITY_PLUGIN_DESCRIPTION_MAX = 120

/** Icons a community plugin may pick. Anything else would render inconsistently. */
export const COMMUNITY_PLUGIN_ICONS = [
  'puzzle',
  'star',
  'heart',
  'vote',
  'calendar',
  'link',
  'chat',
  'book',
  'image',
  'music',
  'game',
  'tool',
  'feed',
  'qa',
] as const

/** Join plugins (members.admit) are deliberately not open to community code yet. */
export const COMMUNITY_PLUGIN_PERMISSIONS: Permission[] = [
  'members.read',
  'content.read',
  'content.write',
  'media.write',
]

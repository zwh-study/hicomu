/**
 * Chat media URL rules, shared by the server (validate before storing a message) and
 * the client (validate before rendering an `<img src>`). Pure — no Node, no DOM.
 *
 * Every URL must point at one of OUR media routes and at the exact scope it belongs to:
 * a group message may only reference its own community's media, a DM only its own
 * thread's. That stops a crafted message from embedding a foreign URL (or another
 * conversation's file) into someone else's bubble.
 */

/** HC's cap: one message carries at most nine images. */
export const MAX_CHAT_IMAGES = 9

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const THREAD_RE = /^[a-f0-9]{32}$/i
const FILE_RE = /^[a-f0-9-]+\.(png|jpg|webp|gif)$/i
const AUDIO_FILE_RE = /^[a-f0-9-]+\.(mp3|m4a|ogg|wav|flac)$/i

/** `/api/media/<spaceId>/<file>` for a specific community. */
export function isCommunityMediaUrl(value: unknown, spaceId: string): value is string {
  if (typeof value !== 'string') return false
  const match = /^\/api\/media\/([^/]+)\/([^/]+)$/.exec(value)
  if (!match) return false
  return (
    UUID_RE.test(match[1]) &&
    UUID_RE.test(spaceId) &&
    match[1].toLowerCase() === spaceId.toLowerCase() &&
    FILE_RE.test(match[2])
  )
}

/** The same space-media scope as `isCommunityMediaUrl`, restricted to audio files. */
export function isAudioMediaUrl(value: unknown, spaceId: string): value is string {
  if (typeof value !== 'string') return false
  const match = /^\/api\/media\/([^/]+)\/([^/]+)$/.exec(value)
  if (!match) return false
  return (
    UUID_RE.test(match[1]) &&
    UUID_RE.test(spaceId) &&
    match[1].toLowerCase() === spaceId.toLowerCase() &&
    AUDIO_FILE_RE.test(match[2])
  )
}

/** `/api/dm-media/<threadId>/<file>` for a specific DM thread. */
export function isThreadMediaUrl(value: unknown, threadId: string): value is string {
  if (typeof value !== 'string') return false
  const match = /^\/api\/dm-media\/([^/]+)\/([^/]+)$/.exec(value)
  if (!match) return false
  return (
    THREAD_RE.test(match[1]) &&
    THREAD_RE.test(threadId) &&
    match[1].toLowerCase() === threadId.toLowerCase() &&
    FILE_RE.test(match[2])
  )
}

/**
 * Accept the wire form of `media`: undefined/null → no images; otherwise an array of
 * strings. Returns null for a malformed shape so the caller can answer 400. Duplicates
 * are dropped — sending the same URL twice must not use two of the nine slots.
 */
export function normaliseChatMedia(value: unknown): string[] | null {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) return null
  if (value.some((entry) => typeof entry !== 'string')) return null
  return [...new Set(value as string[])]
}

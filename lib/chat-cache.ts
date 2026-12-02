import { mergeMessagePages } from './chat-position'
import type { DMMessage } from './types'

/**
 * In-memory conversation cache for client-side navigation (DM, group chat).
 *
 * Next reuses the RSC payload from the first visit on browser back/forward. A chat page
 * restored that way arrives with its first screenful — not the messages received while
 * the tab was open — so `useState(initial)` would visibly rewind the conversation until
 * the next poll. Keeping the latest list in a module cache lets a remount start from what
 * the reader actually saw. Memory only: nothing is written to storage, and keys include
 * the viewer so two accounts in one tab cannot share a cell.
 */

const MAX_THREADS = 20
/** Older pages are re-fetched when needed; the cache only needs the recent window. */
const MAX_MESSAGES = 300

const cache = new Map<string, DMMessage[]>()

export function readChatCache(key: string): DMMessage[] {
  return [...(cache.get(key) ?? [])]
}

export function writeChatCache(key: string, messages: DMMessage[]): void {
  if (messages.length === 0) return
  const kept = messages.length > MAX_MESSAGES ? messages.slice(-MAX_MESSAGES) : messages
  // Re-insert so the most recently used thread is last (Map keeps insertion order).
  cache.delete(key)
  cache.set(key, [...kept])
  while (cache.size > MAX_THREADS) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

/** Cache + whatever the server just sent. Used by the mount/poll merge. */
export function mergeChatCache(key: string, incoming: DMMessage[]): DMMessage[] {
  const merged = mergeMessagePages(readChatCache(key), incoming)
  writeChatCache(key, merged)
  return merged
}

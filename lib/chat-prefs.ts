import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import type { ChatPrefs } from './types'

/**
 * Per-user pinning and muting for chat surfaces.
 *
 * These are "my side" settings: pinning a thread pins it only for me, muting a group
 * chat silences its badge only for me. Nothing here is visible to anyone else, which is
 * why it is a separate store from the appearance prefs — one is about how the app looks,
 * this is about who I want to hear from.
 */

type ChatPrefsFile = { prefs: Record<string, ChatPrefs> }

const EMPTY: ChatPrefs = { pinned: [], muted: [] }

async function load(): Promise<ChatPrefsFile> {
  return readJson<ChatPrefsFile>(p.chatPrefs(), { prefs: {} })
}

/** Caps: enough for any realistic sidebar, small enough that one account cannot bloat the file. */
const MAX_IDS = 200

function sanitise(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, MAX_IDS)
}

export async function getChatPrefs(username: string): Promise<ChatPrefs> {
  const stored = (await load()).prefs[username]
  return { pinned: sanitise(stored?.pinned), muted: sanitise(stored?.muted) }
}

export async function setChatPrefs(
  username: string,
  patch: { pinned?: unknown; muted?: unknown },
): Promise<ChatPrefs> {
  return withLock(p.chatPrefs(), async () => {
    const data = await load()
    const current = data.prefs[username] ?? EMPTY
    const next: ChatPrefs = {
      pinned: patch.pinned === undefined ? sanitise(current.pinned) : sanitise(patch.pinned),
      muted: patch.muted === undefined ? sanitise(current.muted) : sanitise(patch.muted),
    }
    data.prefs[username] = next
    await writeJsonAtomic(p.chatPrefs(), data)
    return next
  })
}

/** Flip one id in one list. Returns the resulting prefs. */
export async function toggleChatPref(
  username: string,
  field: 'pinned' | 'muted',
  id: string,
): Promise<ChatPrefs> {
  const current = await getChatPrefs(username)
  const list = current[field]
  const next = list.includes(id) ? list.filter((item) => item !== id) : [...list, id]
  return setChatPrefs(username, { [field]: next })
}

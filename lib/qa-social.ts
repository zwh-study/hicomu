import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'

/**
 * Per-user Q&A state: which questions I follow, and when I last looked at the Q&A list.
 * Anonymous questions remain anonymous here — the store is keyed by account, never by
 * content authorship.
 */

interface QaSocialFile {
  version: 1
  follows: Record<string, string[]>
  seenAt: Record<string, number>
}

const SPACE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function nullMap<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>
}

function fileOf(spaceId: string): string {
  if (!SPACE_ID_RE.test(spaceId)) throw new Error('invalid_space_id')
  return p.spaceQaSocial(spaceId)
}

function normalize(raw: unknown): QaSocialFile {
  const out: QaSocialFile = { version: 1, follows: nullMap(), seenAt: nullMap() }
  if (typeof raw !== 'object' || raw === null) return out
  const follows = (raw as { follows?: unknown }).follows
  const seenAt = (raw as { seenAt?: unknown }).seenAt
  if (typeof follows === 'object' && follows !== null) {
    for (const [user, ids] of Object.entries(follows as Record<string, unknown>)) {
      if (user === '' || !Array.isArray(ids)) continue
      const clean = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== ''))]
      if (clean.length > 0) out.follows[user] = clean
    }
  }
  if (typeof seenAt === 'object' && seenAt !== null) {
    for (const [user, ts] of Object.entries(seenAt as Record<string, unknown>)) {
      if (user !== '' && typeof ts === 'number' && Number.isFinite(ts)) out.seenAt[user] = ts
    }
  }
  return out
}

const cache = new Map<string, QaSocialFile>()

async function load(spaceId: string): Promise<QaSocialFile> {
  const file = fileOf(spaceId)
  const hit = cache.get(file)
  if (hit) return hit
  const store = normalize(await readJson<unknown>(file, { version: 1, follows: {}, seenAt: {} }))
  cache.set(file, store)
  return store
}

async function save(spaceId: string, store: QaSocialFile): Promise<void> {
  cache.set(fileOf(spaceId), store)
  await writeJsonAtomic(fileOf(spaceId), store)
}

export async function followedQuestions(spaceId: string, viewer: string): Promise<Set<string>> {
  return new Set((await load(spaceId)).follows[viewer] ?? [])
}

export async function isQuestionFollowed(
  spaceId: string,
  questionId: string,
  viewer: string,
): Promise<boolean> {
  return (await load(spaceId)).follows[viewer]?.includes(questionId) ?? false
}

export async function setQuestionFollowed(input: {
  spaceId: string
  questionId: string
  username: string
  following: boolean
}): Promise<{ following: boolean }> {
  return withLock(fileOf(input.spaceId), async () => {
    const store = await load(input.spaceId)
    const ids = new Set(store.follows[input.username] ?? [])
    if (input.following) ids.add(input.questionId)
    else ids.delete(input.questionId)
    if (ids.size === 0) delete store.follows[input.username]
    else store.follows[input.username] = [...ids]
    await save(input.spaceId, store)
    return { following: input.following }
  })
}

/** Last time this viewer opened the Q&A list; 0 means "never recorded". */
export async function qaSeenAt(spaceId: string, viewer: string): Promise<number> {
  return (await load(spaceId)).seenAt[viewer] ?? 0
}

export async function markQaSeen(spaceId: string, viewer: string, at = Date.now()): Promise<number> {
  return withLock(fileOf(spaceId), async () => {
    const store = await load(spaceId)
    const next = Math.max(store.seenAt[viewer] ?? 0, at)
    store.seenAt[viewer] = next
    await save(spaceId, store)
    return next
  })
}

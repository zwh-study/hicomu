import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'

/**
 * Blog likes, scoped to one Space.
 *
 * The `follows` field is still read/written by the HC migration and is preserved when a
 * like rewrites the file, but the follow feature itself was removed on 2026-12-05. Old
 * data stays on disk (no true deletes); no runtime read/write API is exposed for it.
 *
 * Comments are NOT here: they are child Content rows (`parentId` = post id), so the
 * kernel's visibility, authorship and hide/restore rules apply unchanged.
 */

interface SocialFile {
  version: 1
  likes: Record<string, string[]>
  follows: Record<string, string[]>
}

const SPACE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function nullMap<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>
}

function fileOf(spaceId: string): string {
  if (!SPACE_ID_RE.test(spaceId)) throw new Error('invalid_space_id')
  return p.spaceBlogSocial(spaceId)
}

function normalize(raw: unknown): SocialFile {
  const out: SocialFile = { version: 1, likes: nullMap(), follows: nullMap() }
  if (typeof raw !== 'object' || raw === null) return out
  const likes = (raw as { likes?: unknown }).likes
  const follows = (raw as { follows?: unknown }).follows
  if (typeof likes === 'object' && likes !== null) {
    for (const [id, users] of Object.entries(likes as Record<string, unknown>)) {
      if (id === '' || !Array.isArray(users)) continue
      const clean = [...new Set(users.filter((user): user is string => typeof user === 'string' && user !== ''))]
      if (clean.length > 0) out.likes[id] = clean
    }
  }
  if (typeof follows === 'object' && follows !== null) {
    for (const [user, ids] of Object.entries(follows as Record<string, unknown>)) {
      if (user === '' || !Array.isArray(ids)) continue
      const clean = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== ''))]
      if (clean.length > 0) out.follows[user] = clean
    }
  }
  return out
}

/**
 * Deliberately no module-level cache: the page render and the API route are separate
 * server bundles (and may be separate workers), so a cache written by the like route is
 * invisible to the page that reads next — the page looked like the like never stuck.
 * The file is tiny; re-read it. (`content.ts` can cache because it stat-checks size and
 * mtime on every read.)
 */
async function load(spaceId: string): Promise<SocialFile> {
  return normalize(await readJson<unknown>(fileOf(spaceId), { version: 1, likes: {}, follows: {} }))
}

async function save(spaceId: string, store: SocialFile): Promise<void> {
  await writeJsonAtomic(fileOf(spaceId), store)
}

export interface LikeView {
  count: number
  liked: boolean
}

export async function likeInfo(
  spaceId: string,
  postIds: string[],
  viewer: string,
): Promise<Map<string, LikeView>> {
  const store = await load(spaceId)
  const out = new Map<string, LikeView>()
  for (const id of postIds) {
    const users = store.likes[id] ?? []
    out.set(id, { count: users.length, liked: users.includes(viewer) })
  }
  return out
}

/** Toggle one like. Returns the resulting count/state; idempotent for a given action. */
export async function setLiked(input: {
  spaceId: string
  postId: string
  username: string
  liked: boolean
}): Promise<LikeView> {
  return withLock(fileOf(input.spaceId), async () => {
    const store = await load(input.spaceId)
    const users = new Set(store.likes[input.postId] ?? [])
    if (input.liked) users.add(input.username)
    else users.delete(input.username)
    if (users.size === 0) delete store.likes[input.postId]
    else store.likes[input.postId] = [...users]
    await save(input.spaceId, store)
    return { count: users.size, liked: input.liked }
  })
}

/** Migration-only: merge exported likes/follows; existing rows win. */
export async function importBlogSocial(
  spaceId: string,
  input: { likes?: Record<string, string[]>; follows?: Record<string, string[]> },
): Promise<void> {
  await withLock(fileOf(spaceId), async () => {
    const store = await load(spaceId)
    for (const [postId, users] of Object.entries(input.likes ?? {})) {
      if (store.likes[postId]) continue
      const clean = [...new Set(users.filter((user) => typeof user === 'string' && user !== ''))]
      if (clean.length > 0) store.likes[postId] = clean
    }
    for (const [user, ids] of Object.entries(input.follows ?? {})) {
      if (store.follows[user]) continue
      const clean = [...new Set(ids.filter((id) => typeof id === 'string' && id !== ''))]
      if (clean.length > 0) store.follows[user] = clean
    }
    await save(spaceId, store)
  })
}

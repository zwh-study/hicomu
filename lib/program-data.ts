import {
  PROGRAM_DATA_KEYS_MAX,
  PROGRAM_DATA_KEY_MAX,
  PROGRAM_DATA_NAMESPACE_MAX,
} from './program-limits'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'

/**
 * Per-user storage for mini programs, scoped to one Space.
 *
 * A cell is "one person × one program": A's data is invisible to B and to every other
 * program. The sandbox only ever gets this one cell, keyed by the host — the box cannot
 * choose whose cell it reads or writes.
 *
 * Shape: { version: 1, users: { <username>: { <programId>: { <key>: <value> } } } }
 */

type Namespace = Record<string, string>
type StoreShape = { version: 1; users: Record<string, Record<string, Namespace>> }

const SPACE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function nullMap<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>
}

function assertSpaceId(spaceId: string): void {
  if (!SPACE_ID_RE.test(spaceId)) throw new Error('invalid_space_id')
}

function fileOf(spaceId: string): string {
  assertSpaceId(spaceId)
  return p.spaceProgramData(spaceId)
}

function isNamespace(value: unknown): value is Namespace {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return Object.values(value as Record<string, unknown>).every((entry) => typeof entry === 'string')
}

function normalize(raw: unknown): StoreShape {
  const out: StoreShape = { version: 1, users: nullMap() }
  if (typeof raw !== 'object' || raw === null) return out
  const users = (raw as { users?: unknown }).users
  if (typeof users !== 'object' || users === null) return out
  for (const [user, programs] of Object.entries(users as Record<string, unknown>)) {
    if (user === '' || typeof programs !== 'object' || programs === null) continue
    const kept = nullMap<Namespace>()
    for (const [programId, namespace] of Object.entries(programs as Record<string, unknown>)) {
      if (programId !== '' && isNamespace(namespace)) {
        kept[programId] = Object.assign(nullMap<string>(), namespace)
      }
    }
    if (Object.keys(kept).length > 0) out.users[user] = kept
  }
  return out
}

const cache = new Map<string, StoreShape>()

async function load(spaceId: string): Promise<StoreShape> {
  const file = fileOf(spaceId)
  const hit = cache.get(file)
  if (hit) return hit
  const store = normalize(await readJson<unknown>(file, { version: 1, users: {} }))
  cache.set(file, store)
  return store
}

async function save(spaceId: string, store: StoreShape): Promise<void> {
  cache.set(fileOf(spaceId), store)
  await writeJsonAtomic(fileOf(spaceId), store)
}

function bytesOf(namespace: Namespace): number {
  let total = 0
  for (const [key, value] of Object.entries(namespace)) {
    total += Buffer.byteLength(key, 'utf8') + Buffer.byteLength(value, 'utf8')
  }
  return total
}

function sameNamespace(a: Namespace, b: Namespace): boolean {
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => b[key] === a[key])
}

function bytesOfCell(store: StoreShape, user: string, programId: string): number {
  return bytesOf(store.users[user]?.[programId] ?? {})
}

/** One cell, copied — callers cannot mutate the stored object. */
export async function namespaceOf(
  spaceId: string,
  user: string,
  programId: string,
): Promise<Namespace> {
  const store = await load(spaceId)
  return Object.assign(nullMap<string>(), store.users[user]?.[programId] ?? {})
}

/** Total bytes this person uses in this Space (a display number; the quota is per cell). */
export async function usedBytesOf(spaceId: string, user: string): Promise<number> {
  const store = await load(spaceId)
  const programs = store.users[user]
  if (!programs) return 0
  let total = 0
  for (const namespace of Object.values(programs)) total += bytesOf(namespace)
  return total
}

export interface DataOps {
  set?: Record<string, string>
  remove?: string[]
  clear?: boolean
}

export type ApplyResult =
  | { ok: true; used: number }
  | { ok: false; error: string }

/**
 * Apply one diff. Everything is validated in memory first; on any error the stored file
 * is not touched at all. Idempotent: re-sending the same diff is safe.
 */
export async function applyOps(
  spaceId: string,
  user: string,
  programId: string,
  ops: DataOps,
): Promise<ApplyResult> {
  if (user === '' || programId === '') return { ok: false, error: '缺少归属' }
  return withLock(fileOf(spaceId), async () => {
    const store = await load(spaceId)
    const current = store.users[user]?.[programId] ?? nullMap<string>()
    const next: Namespace = ops.clear ? nullMap<string>() : Object.assign(nullMap<string>(), current)

    const incoming = ops.set ?? {}
    if (Array.isArray(incoming) || typeof incoming !== 'object' || incoming === null) {
      return { ok: false, error: 'set 必须是键值对象' }
    }
    for (const [key, value] of Object.entries(incoming)) {
      if (key === '') return { ok: false, error: 'key 不能是空字符串' }
      if (key === '__proto__') return { ok: false, error: 'key 名不能用 __proto__' }
      if (key.length > PROGRAM_DATA_KEY_MAX) {
        return { ok: false, error: `key 名太长（最多 ${PROGRAM_DATA_KEY_MAX} 个字符）` }
      }
      if (typeof value !== 'string') return { ok: false, error: '只能存字符串' }
      next[key] = value
    }
    for (const key of ops.remove ?? []) {
      if (typeof key === 'string') delete next[key]
    }

    if (Object.keys(next).length > PROGRAM_DATA_KEYS_MAX) {
      return { ok: false, error: `一个小程序最多存 ${PROGRAM_DATA_KEYS_MAX} 条` }
    }
    const nextBytes = bytesOf(next)
    if (nextBytes > PROGRAM_DATA_NAMESPACE_MAX) {
      return {
        ok: false,
        error: `这份小程序存满了：每人在这里最多存 ${formatBytes(PROGRAM_DATA_NAMESPACE_MAX)}。删掉一些旧数据再试。`,
      }
    }

    const used = await usedBytesOf(spaceId, user) - bytesOfCell(store, user, programId) + nextBytes
    if (sameNamespace(current, next)) return { ok: true, used }

    if (Object.keys(next).length === 0) {
      const mine = store.users[user]
      if (mine) {
        delete mine[programId]
        if (Object.keys(mine).length === 0) delete store.users[user]
      }
    } else {
      if (!store.users[user]) store.users[user] = nullMap<Namespace>()
      store.users[user]![programId] = next
    }
    await save(spaceId, store)
    return { ok: true, used }
  })
}

/** Migration: merge an exported user→program→key map; existing cells win. */
export async function importProgramData(
  spaceId: string,
  users: Record<string, Record<string, Namespace>>,
): Promise<number> {
  return withLock(fileOf(spaceId), async () => {
    const store = await load(spaceId)
    let imported = 0
    for (const [user, programs] of Object.entries(users)) {
      if (user === '' || typeof programs !== 'object' || programs === null) continue
      for (const [programId, namespace] of Object.entries(programs)) {
        if (programId === '' || !isNamespace(namespace)) continue
        if (store.users[user]?.[programId]) continue
        store.users[user] ??= nullMap<Namespace>()
        store.users[user]![programId] = Object.assign(nullMap<string>(), namespace)
        imported += 1
      }
    }
    if (imported > 0) await save(spaceId, store)
    return imported
  })
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

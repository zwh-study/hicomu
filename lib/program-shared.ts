import { createHmac } from 'node:crypto'
import {
  PROGRAM_SHARED_ITEMS_MAX,
  PROGRAM_SHARED_KEY_MAX,
  PROGRAM_SHARED_QUOTA_BYTES,
  PROGRAM_SHARED_VALUE_MAX,
} from './program-limits'
import { p } from './paths'
import { getProgram } from './programs'
import { readJson, withLock, writeJsonAtomic } from './store'

/**
 * Shared storage for one mini program inside one Space: everyone who can open the
 * program reads the same cell. This is the only place where one member's write becomes
 * visible to everybody, so the limits are strict (4 KB per item, 200 items per list,
 * 20 writes/minute — see lib/program-limits.ts) and every item records who wrote it,
 * although the sandbox only ever sees `mine`.
 *
 * Shape: { version: 1, programs: { <programId>: { kv, lists } } }
 */

interface SharedItem {
  id: string
  v: string
  at: number
  by: string
}

type Cell = { kv: Record<string, SharedItem>; lists: Record<string, SharedItem[]> }
type StoreShape = { version: 1; programs: Record<string, Cell> }

const SPACE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function nullMap<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>
}

function assertSpaceId(spaceId: string): void {
  if (!SPACE_ID_RE.test(spaceId)) throw new Error('invalid_space_id')
}

function fileOf(spaceId: string): string {
  assertSpaceId(spaceId)
  return p.spaceProgramShared(spaceId)
}

function isItem(value: unknown): value is SharedItem {
  if (typeof value !== 'object' || value === null) return false
  const { id, v, at, by } = value as Partial<SharedItem>
  return (
    typeof id === 'string' && id !== '' && typeof v === 'string' && typeof at === 'number' && typeof by === 'string'
  )
}

function isCell(value: unknown): value is Cell {
  if (typeof value !== 'object' || value === null) return false
  const { kv, lists } = value as Partial<Cell>
  if (typeof kv !== 'object' || kv === null || typeof lists !== 'object' || lists === null) return false
  return (
    Object.values(kv).every(isItem) &&
    Object.values(lists).every((list) => Array.isArray(list) && list.every(isItem))
  )
}

function normalize(raw: unknown): StoreShape {
  const out: StoreShape = { version: 1, programs: nullMap() }
  if (typeof raw !== 'object' || raw === null) return out
  const programs = (raw as { programs?: unknown }).programs
  if (typeof programs !== 'object' || programs === null) return out
  for (const [id, cell] of Object.entries(programs as Record<string, unknown>)) {
    if (id === '' || !isCell(cell)) continue
    const kv = nullMap<SharedItem>()
    for (const [key, item] of Object.entries(cell.kv)) kv[key] = { ...item }
    const lists = nullMap<SharedItem[]>()
    for (const [key, items] of Object.entries(cell.lists)) lists[key] = items.map((item) => ({ ...item }))
    out.programs[id] = { kv, lists }
  }
  return out
}

const cache = new Map<string, StoreShape>()

async function load(spaceId: string): Promise<StoreShape> {
  const file = fileOf(spaceId)
  const hit = cache.get(file)
  if (hit) return hit
  const store = normalize(await readJson<unknown>(file, { version: 1, programs: {} }))
  cache.set(file, store)
  return store
}

async function save(spaceId: string, store: StoreShape): Promise<void> {
  cache.set(fileOf(spaceId), store)
  await writeJsonAtomic(fileOf(spaceId), store)
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function bytesOfItem(item: SharedItem): number {
  return (
    Buffer.byteLength(item.id, 'utf8') +
    Buffer.byteLength(item.v, 'utf8') +
    Buffer.byteLength(item.by, 'utf8') +
    24
  )
}

function bytesOfCell(cell: Cell): number {
  let total = 0
  for (const key of Object.keys(cell.kv)) {
    total += Buffer.byteLength(key, 'utf8') + bytesOfItem(cell.kv[key]!)
  }
  for (const [key, items] of Object.entries(cell.lists)) {
    total += Buffer.byteLength(key, 'utf8')
    for (const item of items) total += bytesOfItem(item)
  }
  return total
}

/** The author's total shared-storage usage across their programs in this Space. */
async function usageOfAuthor(spaceId: string, store: StoreShape, owner: string): Promise<number> {
  let total = 0
  for (const [id, cell] of Object.entries(store.programs)) {
    const program = await getProgram(spaceId, id)
    if (program?.owner === owner) total += bytesOfCell(cell)
  }
  return total
}

export async function sharedUsageFor(spaceId: string, owner: string): Promise<number> {
  return usageOfAuthor(spaceId, await load(spaceId), owner)
}

/** Opaque per-user token: stable within one program, useless across programs/people. */
export function sharedMeToken(user: string, programId: string): string {
  const secret = process.env.SESSION_SECRET || 'hicomu-shared-local'
  return createHmac('sha256', `hicomu:shared:${secret}`)
    .update(`${user}\u0000${programId}`)
    .digest('hex')
    .slice(0, 16)
}

export interface SharedSnapshot {
  kv: Record<string, { v: string; at: number; mine: boolean }>
  lists: Record<string, Array<{ id: string; v: string; at: number; mine: boolean }>>
  me: string
}

export async function sharedSnapshotFor(
  spaceId: string,
  programId: string,
  viewer: string,
): Promise<SharedSnapshot> {
  const store = await load(spaceId)
  const cell = store.programs[programId]
  const kv: SharedSnapshot['kv'] = nullMap()
  const lists: SharedSnapshot['lists'] = nullMap()
  if (cell) {
    for (const [key, item] of Object.entries(cell.kv)) {
      kv[key] = { v: item.v, at: item.at, mine: item.by === viewer }
    }
    for (const [key, items] of Object.entries(cell.lists)) {
      lists[key] = items.map((item) => ({ id: item.id, v: item.v, at: item.at, mine: item.by === viewer }))
    }
  }
  return { kv, lists, me: sharedMeToken(viewer, programId) }
}

export type SharedOp =
  | { op: 'set'; key: string; value: string }
  | { op: 'remove'; key: string }
  | { op: 'append'; key: string; value: string }
  | { op: 'del'; key: string; id: string }
  | { op: 'inc'; key: string; by: number }
  | { op: 'clear' }

export type SharedResult =
  | { ok: true; data?: unknown; used: number; total: number }
  | { ok: false; error: string }

function checkKey(key: unknown): string | null {
  if (typeof key !== 'string' || key === '' || key.length > PROGRAM_SHARED_KEY_MAX) return null
  if (key === '__proto__') return null
  return key
}

function checkValue(value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: '只能存字符串' }
  if (Buffer.byteLength(value, 'utf8') > PROGRAM_SHARED_VALUE_MAX) {
    return { ok: false, error: `一条最多 ${formatBytes(PROGRAM_SHARED_VALUE_MAX)}` }
  }
  return { ok: true, value }
}

/** Apply one shared-storage write. Permission was checked by the route. */
export async function applySharedOp(
  spaceId: string,
  programId: string,
  user: string,
  op: SharedOp,
): Promise<SharedResult> {
  return withLock(fileOf(spaceId), async () => {
    const program = await getProgram(spaceId, programId)
    if (!program) return { ok: false, error: '找不到这一份小程序' }
    const owner = program.owner
    const total = PROGRAM_SHARED_QUOTA_BYTES

    const store = await load(spaceId)
    const current = store.programs[programId]
    const cell: Cell = current ?? { kv: nullMap<SharedItem>(), lists: nullMap<SharedItem[]>() }
    const now = Date.now()

    if (op.op === 'clear') {
      if (bytesOfCell(cell) === 0) return { ok: true, used: await usageOfAuthor(spaceId, store, owner), total }
      delete store.programs[programId]
      await save(spaceId, store)
      return { ok: true, used: await usageOfAuthor(spaceId, store, owner), total }
    }

    const nextKv = Object.assign(nullMap<SharedItem>(), cell.kv)
    const nextLists = nullMap<SharedItem[]>()
    for (const [key, items] of Object.entries(cell.lists)) nextLists[key] = [...items]
    const next: Cell = { kv: nextKv, lists: nextLists }
    let data: unknown

    if (op.op === 'set' || op.op === 'append' || op.op === 'inc') {
      const key = checkKey(op.key)
      if (key === null) return { ok: false, error: `key 名最多 ${PROGRAM_SHARED_KEY_MAX} 个字符` }

      if (op.op === 'set') {
        const checked = checkValue(op.value)
        if (!checked.ok) return checked
        if (!(key in nextKv) && Object.keys(nextKv).length >= PROGRAM_SHARED_ITEMS_MAX) {
          return { ok: false, error: `一个共享存储最多留 ${PROGRAM_SHARED_ITEMS_MAX} 个键` }
        }
        nextKv[key] = { id: nextKv[key]?.id ?? newId(), v: checked.value, at: now, by: user }
      } else if (op.op === 'append') {
        const checked = checkValue(op.value)
        if (!checked.ok) return checked
        const list = nextLists[key] ? [...nextLists[key]!] : []
        const item: SharedItem = { id: newId(), v: checked.value, at: now, by: user }
        list.push(item)
        while (list.length > PROGRAM_SHARED_ITEMS_MAX) list.shift()
        nextLists[key] = list
        data = { id: item.id, at: item.at }
      } else {
        const by = typeof op.by === 'number' && Number.isFinite(op.by) ? Math.trunc(op.by) : 0
        if (by === 0) return { ok: false, error: '加多少得给个非零的数' }
        const currentValue = Number(nextKv[key]?.v ?? 0)
        const base = Number.isFinite(currentValue) ? currentValue : 0
        nextKv[key] = { id: nextKv[key]?.id ?? newId(), v: String(base + by), at: now, by: user }
        data = { value: base + by }
      }
    } else if (op.op === 'remove') {
      const key = checkKey(op.key)
      if (key === null) return { ok: false, error: 'key 名不对' }
      delete nextKv[key]
      delete nextLists[key]
    } else {
      const key = checkKey(op.key)
      if (key === null || typeof op.id !== 'string') return { ok: false, error: '要删哪一条？' }
      const list = nextLists[key]
      if (!list) return { ok: false, error: '这里没有这样一条列表' }
      const index = list.findIndex((item) => item.id === op.id)
      if (index === -1) return { ok: false, error: '这一条已经不在了' }
      if (list[index]!.by !== user) return { ok: false, error: '只能删自己写的' }
      list.splice(index, 1)
      if (list.length === 0) delete nextLists[key]
    }

    const usedWithoutThis = (await usageOfAuthor(spaceId, store, owner)) - bytesOfCell(cell)
    const used = usedWithoutThis + bytesOfCell(next)
    if (used > total) {
      return {
        ok: false,
        error:
          `这一份小程序的公共空间满了（一共 ${formatBytes(total)}，作者名下已经用了 ${formatBytes(usedWithoutThis)}）。` +
          `跟作者说一声，让他清一下。`,
      }
    }

    store.programs[programId] = next
    if (Object.keys(next.kv).length === 0 && Object.keys(next.lists).length === 0) {
      delete store.programs[programId]
    }
    await save(spaceId, store)
    return { ok: true, data, used, total }
  })
}

/** Migration: insert exported shared cells; existing cells win. */
export async function importProgramShared(
  spaceId: string,
  programs: Record<string, Cell>,
): Promise<number> {
  return withLock(fileOf(spaceId), async () => {
    const store = await load(spaceId)
    let imported = 0
    for (const [programId, cell] of Object.entries(programs)) {
      if (programId === '' || !isCell(cell) || store.programs[programId]) continue
      store.programs[programId] = normalize({ programs: { [programId]: cell } }).programs[programId]!
      imported += 1
    }
    if (imported > 0) await save(spaceId, store)
    return imported
  })
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

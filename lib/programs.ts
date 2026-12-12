import { promises as fs } from 'node:fs'
import { isProgramCategory, PROGRAM_DEFAULT_CATEGORY } from './program-categories'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'

/**
 * Mini programs, scoped to one Space.
 *
 * A program is an HTML document that plays inside a sealed sandbox iframe (see
 * `components/ProgramSandbox.tsx`). The data lives next to the Space like every other
 * plugin's data, so one community can never read another's programs.
 *
 * Two version slots, copied from HC because the flow proved itself:
 *   live     the approved version the shelf serves
 *   pending  a new submission waiting for the community owner/admin
 * They coexist: editing never takes the live version down.
 */

export interface ProgramVersion {
  title: string
  html: string
  /** Category travels with the submission (a rejected one must not change the live tag). */
  category?: string
  ts: number
  /** UTF-8 byte size, computed once on submit — lists and quotas read it repeatedly. */
  bytes: number
}

export interface ProgramReview {
  status: 'approved' | 'rejected'
  /** Rejection reason; empty on approval. */
  reason?: string
  /** The rejected version's title (the body is discarded on rejection). */
  title?: string
  ts: number
  by: string
}

export interface MiniProgram {
  id: string
  /** Author's username (identity; display names may change). */
  owner: string
  live?: ProgramVersion
  pending?: ProgramVersion
  lastReview?: ProgramReview
  updatedAt: number
  /** Hidden by a moderator; nothing is deleted and it can be restored. */
  hiddenAt?: number
  hiddenBy?: string
  /**
   * A community owner/admin explicitly published this program to the site-wide
   * explore feed. Presence = published; clearing the field = taken back. Listing still
   * requires a public community and a live, visible program (checked at read time).
   */
  exploreAt?: number
  exploreBy?: string
}

/** List shape: never includes HTML. */
export type ProgramVersionMeta = Omit<ProgramVersion, 'html'>

export interface ProgramMeta {
  id: string
  owner: string
  live?: ProgramVersionMeta
  pending?: ProgramVersionMeta
  lastReview?: ProgramReview
  updatedAt: number
  hiddenAt?: number
  hiddenBy?: string
  exploreAt?: number
  exploreBy?: string
}

/** Per-owner quota inside one Space. */
export const PROGRAM_QUOTA_BYTES = 1024 * 1024
export const PROGRAM_MAX_COUNT = 20
export const PROGRAM_MAX_TITLE = 30
export const PROGRAM_MAX_REASON = 200

const SPACE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/

type StoreShape = { version: 1; programs: MiniProgram[] }

function assertSpaceId(spaceId: string): void {
  if (!SPACE_ID_RE.test(spaceId)) throw new Error('invalid_space_id')
}

function fileOf(spaceId: string): string {
  assertSpaceId(spaceId)
  return p.spacePrograms(spaceId)
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isValidVersion(value: unknown): value is ProgramVersion {
  if (typeof value !== 'object' || value === null) return false
  const { title, html, category, ts, bytes } = value as Partial<ProgramVersion>
  return (
    typeof title === 'string' &&
    title !== '' &&
    typeof html === 'string' &&
    isOptionalString(category) &&
    typeof ts === 'number' &&
    typeof bytes === 'number'
  )
}

function isValidProgram(value: unknown): value is MiniProgram {
  if (typeof value !== 'object' || value === null) return false
  const { id, owner, live, pending, hiddenAt, hiddenBy, exploreAt, exploreBy } =
    value as Partial<MiniProgram>
  return (
    typeof id === 'string' &&
    ID_RE.test(id) &&
    typeof owner === 'string' &&
    owner !== '' &&
    (live === undefined || isValidVersion(live)) &&
    (pending === undefined || isValidVersion(pending)) &&
    (hiddenAt === undefined || typeof hiddenAt === 'number') &&
    isOptionalString(hiddenBy) &&
    (exploreAt === undefined || typeof exploreAt === 'number') &&
    isOptionalString(exploreBy)
  )
}

/**
 * Per-file cache, stat-checked on every read. A plain module cache is NOT enough:
 * the API route and the page render run in separate server bundles (and may be
 * separate workers), so a write updates one bundle's cache while the page keeps
 * serving the other's stale copy — the "publish to explore did nothing" bug.
 * `programs.json` can be 10 MB in a migrated community, hence the cache at all.
 */
const cache = new Map<string, { size: number; mtimeMs: number; programs: MiniProgram[] }>()

export async function loadPrograms(spaceId: string): Promise<MiniProgram[]> {
  const file = fileOf(spaceId)
  let stat: Awaited<ReturnType<typeof fs.stat>> | null = null
  try {
    stat = await fs.stat(file)
    const hit = cache.get(file)
    if (hit && hit.size === stat.size && hit.mtimeMs === stat.mtimeMs) return [...hit.programs]
  } catch {
    // Missing file: the empty store below.
  }
  const data = await readJson<StoreShape>(file, { version: 1, programs: [] })
  const programs = Array.isArray(data.programs) ? data.programs.filter(isValidProgram) : []
  if (stat) cache.set(file, { size: stat.size, mtimeMs: stat.mtimeMs, programs })
  return [...programs]
}

async function mutate<T>(
  spaceId: string,
  fn: (programs: MiniProgram[]) => { result: T; changed: boolean },
): Promise<T> {
  return withLock(fileOf(spaceId), async () => {
    const programs = await loadPrograms(spaceId)
    const { result, changed } = fn(programs)
    if (changed) {
      await writeJsonAtomic(fileOf(spaceId), { version: 1, programs })
      // Drop the cache: the next read stats the fresh file and re-parses it.
      cache.delete(fileOf(spaceId))
    }
    return result
  })
}

function clip(value: string, max: number): string {
  const chars = [...value.trim()]
  return chars.length > max ? chars.slice(0, max).join('') : chars.join('')
}

function versionMeta(version: ProgramVersion): ProgramVersionMeta {
  const { html: _html, ...meta } = version
  return meta
}

/**
 * Cost is the larger of the two slots, not their sum: a 900 KB program must still be
 * editable while its approved version stays online.
 */
function costOf(program: MiniProgram): number {
  return Math.max(program.live?.bytes ?? 0, program.pending?.bytes ?? 0)
}

export function programUsage(programs: MiniProgram[], owner: string): number {
  return programs
    .filter((program) => program.owner === owner)
    .reduce((total, program) => total + costOf(program), 0)
}

export function programCount(programs: MiniProgram[], owner: string): number {
  return programs.filter((program) => program.owner === owner).length
}

/** Every program in the Space, newest change first, without HTML. */
export async function listProgramMetas(spaceId: string): Promise<ProgramMeta[]> {
  return [...(await loadPrograms(spaceId))]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((program) => ({
      id: program.id,
      owner: program.owner,
      ...(program.live ? { live: versionMeta(program.live) } : {}),
      ...(program.pending ? { pending: versionMeta(program.pending) } : {}),
      ...(program.lastReview ? { lastReview: program.lastReview } : {}),
      updatedAt: program.updatedAt,
      ...(program.hiddenAt ? { hiddenAt: program.hiddenAt } : {}),
      ...(program.hiddenBy ? { hiddenBy: program.hiddenBy } : {}),
      ...(program.exploreAt ? { exploreAt: program.exploreAt } : {}),
      ...(program.exploreBy ? { exploreBy: program.exploreBy } : {}),
    }))
}

export async function getProgram(spaceId: string, id: string): Promise<MiniProgram | null> {
  if (!ID_RE.test(id)) return null
  return (await loadPrograms(spaceId)).find((program) => program.id === id) ?? null
}

export async function getProgramVersion(
  spaceId: string,
  id: string,
  slot: 'live' | 'pending',
): Promise<ProgramVersion | null> {
  const program = await getProgram(spaceId, id)
  if (!program) return null
  return (slot === 'live' ? program.live : program.pending) ?? null
}

/** Author and moderators can always open it; everyone else only a live, visible one. */
export function canRunProgram(
  program: MiniProgram,
  username: string,
  isModerator: boolean,
): boolean {
  if (program.owner === username || isModerator) return true
  return Boolean(program.live && !program.hiddenAt)
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * `updatedAt` must be strictly increasing inside a Space.
 *
 * Two changes can land in the same millisecond (submit + approve, or two programs made
 * back to back). `listProgramMetas` sorts by this field alone, so a tie lets insertion
 * order win and shows an older program above a newer one. Bumping past the current
 * maximum keeps "newest change first" true without storing a counter.
 */
function nextChangeTime(programs: MiniProgram[], now = Date.now()): number {
  let latest = 0
  for (const program of programs) latest = Math.max(latest, program.updatedAt)
  return Math.max(now, latest + 1)
}

export type SubmitResult =
  | { ok: true; unchanged: boolean; categoryOnly?: true }
  | { ok: false; error: string }

/**
 * Submit a new program or replace an existing one's pending slot. Never touches `live`.
 * Category-only edits go straight to the live version: the content was already approved
 * and the category is metadata, so there is nothing new to review.
 */
export async function submitProgram(
  spaceId: string,
  owner: string,
  input: { id?: unknown; title?: unknown; html?: unknown; category?: unknown },
): Promise<SubmitResult> {
  if (typeof input.title !== 'string' || input.title.trim() === '') {
    return { ok: false, error: '请先给小程序起个名字' }
  }
  if (typeof input.html !== 'string' || input.html.trim() === '') {
    return { ok: false, error: 'HTML 内容为空' }
  }
  const id = typeof input.id === 'string' && input.id.trim() !== '' ? input.id.trim() : null
  if (id && !ID_RE.test(id)) return { ok: false, error: '找不到这一份小程序' }
  const title = clip(input.title, PROGRAM_MAX_TITLE)
  const html = input.html
  const bytes = Buffer.byteLength(html, 'utf8')

  return mutate<SubmitResult>(spaceId, (programs) => {
    const existing = id ? programs.find((program) => program.id === id) : null
    if (id && !existing) return { result: { ok: false, error: '找不到这一份小程序' } as const, changed: false }
    if (existing && existing.owner !== owner) {
      return { result: { ok: false, error: '这不是你的小程序' } as const, changed: false }
    }

    if (existing?.live && existing.live.html === html && existing.live.title === title) {
      const liveCategory = existing.live.category ?? PROGRAM_DEFAULT_CATEGORY
      const wanted = isProgramCategory(input.category) ? input.category : liveCategory
      if (wanted === liveCategory) {
        return { result: { ok: true, unchanged: true } as const, changed: false }
      }
      existing.live.category = wanted
      existing.updatedAt = nextChangeTime(programs)
      return { result: { ok: true, unchanged: false, categoryOnly: true } as const, changed: true }
    }

    const usedWithoutThis = programUsage(programs, owner) - (existing ? costOf(existing) : 0)
    const cost = Math.max(existing?.live?.bytes ?? 0, bytes)
    if (usedWithoutThis + cost > PROGRAM_QUOTA_BYTES) {
      return {
        result: {
          ok: false,
          error: `一个人在这个社区最多占 ${formatBytes(PROGRAM_QUOTA_BYTES)}；已用 ${formatBytes(usedWithoutThis)}，这一份要占 ${formatBytes(cost)}。`,
        } as const,
        changed: false,
      }
    }
    if (!existing && programCount(programs, owner) >= PROGRAM_MAX_COUNT) {
      return { result: { ok: false, error: `最多 ${PROGRAM_MAX_COUNT} 个小程序，先撤掉一个再传` } as const, changed: false }
    }

    const now = nextChangeTime(programs)
    const category = isProgramCategory(input.category)
      ? input.category
      : (existing?.live?.category ?? PROGRAM_DEFAULT_CATEGORY)
    const pending: ProgramVersion = { title, html, category, ts: now, bytes }
    if (existing) {
      existing.pending = pending
      existing.updatedAt = now
    } else {
      programs.push({ id: newId(), owner, pending, updatedAt: now })
    }
    return { result: { ok: true, unchanged: false } as const, changed: true }
  })
}

export type ReviewResult = { ok: true } | { ok: false; error: string }

/** Approve → pending becomes live; reject → pending is dropped, live stays untouched. */
export async function reviewProgram(
  spaceId: string,
  id: string,
  action: 'approve' | 'reject',
  by: string,
  reason?: string,
): Promise<ReviewResult> {
  return mutate<ReviewResult>(spaceId, (programs) => {
    const program = programs.find((entry) => entry.id === id)
    if (!program) return { result: { ok: false, error: '没有这一份小程序' } as const, changed: false }
    if (!program.pending) {
      return { result: { ok: false, error: '这一份没有待审核的新版本' } as const, changed: false }
    }
    const now = nextChangeTime(programs)
    if (action === 'approve') {
      program.live = program.pending
      delete program.pending
      program.lastReview = { status: 'approved', ts: now, by }
    } else {
      const title = program.pending.title
      delete program.pending
      const trimmed = clip(reason ?? '', PROGRAM_MAX_REASON)
      program.lastReview = {
        status: 'rejected',
        ts: now,
        by,
        title,
        ...(trimmed ? { reason: trimmed } : {}),
      }
    }
    program.updatedAt = now
    return { result: { ok: true } as const, changed: true }
  })
}

/**
 * Publish/take back a program's placement in the site-wide explore feed. Moderator-only
 * behaviour is enforced by the route; read-time checks still require a public community
 * and a live, visible version, so a stale flag on a private community lists nothing.
 */
export async function setProgramExplore(
  spaceId: string,
  id: string,
  explore: boolean,
  by: string,
): Promise<MiniProgram | null> {
  return mutate(spaceId, (programs) => {
    const program = programs.find((entry) => entry.id === id)
    if (!program) return { result: null, changed: false }
    if (explore) {
      program.exploreAt = Date.now()
      program.exploreBy = by
    } else {
      delete program.exploreAt
      delete program.exploreBy
    }
    program.updatedAt = nextChangeTime(programs)
    return { result: program, changed: true }
  })
}

/** Programs whose space published them to explore (space-level filter is the caller's). */
export function exploredPrograms(programs: MiniProgram[]): MiniProgram[] {
  return programs.filter(
    (program) => program.exploreAt !== undefined && program.live && !program.hiddenAt,
  )
}

/** Hide/restore (never delete); moderator-only behaviour is enforced by the route. */
export async function setProgramHidden(
  spaceId: string,
  id: string,
  hidden: boolean,
  by: string,
): Promise<MiniProgram | null> {
  return mutate(spaceId, (programs) => {
    const program = programs.find((entry) => entry.id === id)
    if (!program) return { result: null, changed: false }
    if (hidden) {
      program.hiddenAt = Date.now()
      program.hiddenBy = by
    } else {
      delete program.hiddenAt
      delete program.hiddenBy
    }
    program.updatedAt = nextChangeTime(programs)
    return { result: program, changed: true }
  })
}

/**
 * Migration-only: insert a program exactly as exported from HC, keeping its id so
 * re-running the import cannot duplicate anything. Existing ids are left untouched.
 */
export async function importProgram(
  spaceId: string,
  program: MiniProgram,
): Promise<'imported' | 'skipped'> {
  if (!isValidProgram(program)) throw new Error('invalid_program')
  return mutate(spaceId, (programs) => {
    if (programs.some((entry) => entry.id === program.id)) {
      return { result: 'skipped' as const, changed: false }
    }
    programs.push(program)
    return { result: 'imported' as const, changed: true }
  })
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

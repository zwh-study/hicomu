import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import { findUser } from './users'
import { userFromRequest } from './session'
import type { User } from './types'

/**
 * Personal Access Tokens (PATs) for external AI clients (MCP Server / Authoring API).
 * Only SHA-256 hashes are persisted on disk; plaintext tokens are returned once at mint time.
 */

export interface PatRecord {
  id: string
  username: string
  name: string
  prefix: string
  hash: string
  createdAt: number
  lastUsedAt: number | null
  expiresAt: number | null
}

export interface PublicPat {
  id: string
  name: string
  prefix: string
  createdAt: number
  lastUsedAt: number | null
  expiresAt: number | null
}

type PatStoreFile = {
  version: 1
  tokens: PatRecord[]
}

const PAT_PREFIX = 'hicomu_pat_'
const MAX_PATS_PER_USER = 20

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}

async function loadPatStore(): Promise<PatStoreFile> {
  const data = await readJson<PatStoreFile>(p.pats(), { version: 1, tokens: [] })
  return {
    version: 1,
    tokens: Array.isArray(data.tokens) ? data.tokens : [],
  }
}

export async function createPat(input: {
  username: string
  name: string
  expiresInDays?: number
}): Promise<{ token: string; record: PublicPat }> {
  const name = input.name.trim().slice(0, 48)
  if (!name) throw new Error('invalid_name')

  const secret = `${PAT_PREFIX}${randomBytes(24).toString('hex')}`
  const now = Date.now()
  const expiresAt =
    typeof input.expiresInDays === 'number' && Number.isFinite(input.expiresInDays) && input.expiresInDays > 0
      ? now + Math.min(365, Math.round(input.expiresInDays)) * 86_400_000
      : null

  const record: PatRecord = {
    id: randomUUID(),
    username: input.username,
    name,
    prefix: secret.slice(0, 18),
    hash: hashToken(secret),
    createdAt: now,
    lastUsedAt: null,
    expiresAt,
  }

  await withLock(p.pats(), async () => {
    const store = await loadPatStore()
    const userCount = store.tokens.filter((t) => t.username === input.username).length
    if (userCount >= MAX_PATS_PER_USER) throw new Error('too_many_tokens')
    store.tokens.push(record)
    await writeJsonAtomic(p.pats(), store)
  })

  return {
    token: secret,
    record: {
      id: record.id,
      name: record.name,
      prefix: record.prefix,
      createdAt: record.createdAt,
      lastUsedAt: record.lastUsedAt,
      expiresAt: record.expiresAt,
    },
  }
}

export async function listPats(username: string): Promise<PublicPat[]> {
  const store = await loadPatStore()
  return store.tokens
    .filter((t) => t.username === username)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((t) => ({
      id: t.id,
      name: t.name,
      prefix: t.prefix,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt,
      expiresAt: t.expiresAt,
    }))
}

export async function revokePat(username: string, tokenId: string): Promise<boolean> {
  return withLock(p.pats(), async () => {
    const store = await loadPatStore()
    const before = store.tokens.length
    store.tokens = store.tokens.filter((t) => !(t.username === username && t.id === tokenId))
    if (store.tokens.length === before) return false
    await writeJsonAtomic(p.pats(), store)
    return true
  })
}

export async function authenticatePatToken(rawToken: string): Promise<User | null> {
  const trimmed = rawToken.trim()
  if (!trimmed.startsWith(PAT_PREFIX) || trimmed.length < 32) return null
  const hashed = hashToken(trimmed)
  const store = await loadPatStore()
  const match = store.tokens.find((t) => t.hash === hashed)
  if (!match) return null
  if (match.expiresAt && match.expiresAt < Date.now()) return null
  const user = await findUser(match.username)
  if (!user) return null

  // Best-effort lastUsedAt update (throttled to 1 min to avoid write churn).
  const now = Date.now()
  if (!match.lastUsedAt || now - match.lastUsedAt > 60_000) {
    void withLock(p.pats(), async () => {
      const latest = await loadPatStore()
      const target = latest.tokens.find((t) => t.id === match.id)
      if (target) {
        target.lastUsedAt = now
        await writeJsonAtomic(p.pats(), latest)
      }
    }).catch(() => {})
  }
  return user
}

/**
 * Resolve the acting user for Authoring API routes:
 * accepts either `Authorization: Bearer hicomu_pat_...` (MCP/CLI) or a standard session cookie.
 */
export async function requireAuthorUser(request: Request): Promise<User> {
  const authHeader = request.headers.get('authorization') ?? ''
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const raw = authHeader.slice(7).trim()
    const user = await authenticatePatToken(raw)
    if (!user) throw new Error('unauthorized')
    return user
  }
  const sessionUser = await userFromRequest(request)
  if (!sessionUser) throw new Error('unauthorized')
  return sessionUser
}

import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { getMembership } from './communities'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import {
  COMMUNITY_PLUGIN_CODE_MAX,
  COMMUNITY_PLUGIN_DESCRIPTION_MAX,
  COMMUNITY_PLUGIN_ICONS,
  COMMUNITY_PLUGIN_ID_RE,
  COMMUNITY_PLUGIN_NAME_MAX,
  COMMUNITY_PLUGIN_PERMISSIONS,
  COMMUNITY_PLUGIN_STORAGE_BYTES,
  COMMUNITY_PLUGIN_VERSION_RE,
} from './community-plugin-shared'
import type {
  CommunityPluginRecord,
  CommunityPluginVersion,
  Permission,
  PluginManifest,
  PluginSurface,
} from './types'

export {
  COMMUNITY_PLUGIN_CODE_MAX,
  COMMUNITY_PLUGIN_DESCRIPTION_MAX,
  COMMUNITY_PLUGIN_ICONS,
  COMMUNITY_PLUGIN_ID_RE,
  COMMUNITY_PLUGIN_NAME_MAX,
  COMMUNITY_PLUGIN_PERMISSIONS,
  COMMUNITY_PLUGIN_STORAGE_BYTES,
  COMMUNITY_PLUGIN_VERSION_RE,
} from './community-plugin-shared'

/**
 * The site-wide library for community-authored plugins (M4).
 *
 * An author writes one HTML document and submits it from a community where they are a
 * builder or above. Site admins review every version before it can be installed. The
 * registry is site-level: approval puts a plugin in one shared library, and any community
 * may install the approved version (installs pin that version; upgrades are manual).
 *
 * The code never runs on our origin. The host page mounts it in an opaque-origin iframe
 * and talks to it over a small postMessage RPC; see lib/plugin-runtime.ts.
 */

const NAME_MAX = COMMUNITY_PLUGIN_NAME_MAX
const DESCRIPTION_MAX = COMMUNITY_PLUGIN_DESCRIPTION_MAX
const NOTE_MAX = 500
const VERSIONS_MAX = 100

type RegistryFile = {
  version: 1
  plugins: Record<string, CommunityPluginRecord>
}

const registryCache = new Map<string, { size: number; mtimeMs: number; data: RegistryFile }>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isCommunityPluginId(pluginId: string): boolean {
  return COMMUNITY_PLUGIN_ID_RE.test(pluginId)
}

/** The one route shape a community plugin page uses under `/c/<slug>`. */
export function communityPluginRoute(pluginId: string): string {
  return `p/${pluginId}`
}

export function newCommunityPluginId(): string {
  return `cp-${randomBytes(6).toString('hex')}`
}

function normalizeVersion(raw: unknown): CommunityPluginVersion | null {
  if (!isRecord(raw)) return null
  if (typeof raw.version !== 'string' || !COMMUNITY_PLUGIN_VERSION_RE.test(raw.version)) return null
  const status = raw.status
  if (status !== 'pending' && status !== 'approved' && status !== 'rejected') return null
  if (typeof raw.submittedAt !== 'number' || !Number.isFinite(raw.submittedAt)) return null
  const out: CommunityPluginVersion = {
    version: raw.version,
    status,
    submittedAt: raw.submittedAt,
  }
  if (typeof raw.reviewedAt === 'number' && Number.isFinite(raw.reviewedAt)) out.reviewedAt = raw.reviewedAt
  if (typeof raw.reviewedBy === 'string' && raw.reviewedBy) out.reviewedBy = raw.reviewedBy
  if (typeof raw.note === 'string' && raw.note) out.note = raw.note.slice(0, NOTE_MAX)
  return out
}

function normalizeRecord(pluginId: string, raw: unknown): CommunityPluginRecord | null {
  if (!isRecord(raw)) return null
  if (!isRecord(raw.manifest)) return null
  const manifest = raw.manifest
  if (manifest.id !== pluginId || manifest.kind !== 'community') return null
  if (typeof manifest.name !== 'string' || typeof manifest.description !== 'string') return null
  if (typeof raw.originSpaceId !== 'string' || typeof raw.authorUsername !== 'string') return null
  if (typeof raw.createdAt !== 'number' || !Number.isFinite(raw.createdAt)) return null
  if (!Array.isArray(raw.versions)) return null
  const versions = raw.versions
    .map((version) => normalizeVersion(version))
    .filter((version): version is CommunityPluginVersion => version !== null)
    .slice(0, VERSIONS_MAX)
  if (versions.length === 0) return null
  const record: CommunityPluginRecord = {
    id: pluginId,
    originSpaceId: raw.originSpaceId,
    authorUsername: raw.authorUsername,
    createdAt: raw.createdAt,
    manifest: {
      ...(manifest as unknown as Omit<PluginManifest, 'version'>),
      id: pluginId,
      kind: 'community',
    },
    versions,
  }
  if (typeof raw.delistedAt === 'number' && Number.isFinite(raw.delistedAt)) record.delistedAt = raw.delistedAt
  if (raw.delistedAt === null) record.delistedAt = null
  return record
}

function normalizeRegistry(raw: unknown): RegistryFile {
  const out: RegistryFile = { version: 1, plugins: {} }
  if (!isRecord(raw) || !isRecord(raw.plugins)) return out
  for (const [pluginId, value] of Object.entries(raw.plugins)) {
    if (!COMMUNITY_PLUGIN_ID_RE.test(pluginId)) continue
    const record = normalizeRecord(pluginId, value)
    if (record) out.plugins[pluginId] = record
  }
  return out
}

async function loadRegistry(): Promise<RegistryFile> {
  const file = p.pluginRegistry()
  let stat: Awaited<ReturnType<typeof fs.stat>> | null = null
  try {
    stat = await fs.stat(file)
    const hit = registryCache.get(file)
    if (hit && hit.size === stat.size && hit.mtimeMs === stat.mtimeMs) return hit.data
  } catch {
    // Missing registry: an empty library below.
  }
  const data = normalizeRegistry(await readJson<unknown>(file, { version: 1, plugins: {} }))
  if (stat) registryCache.set(file, { size: stat.size, mtimeMs: stat.mtimeMs, data })
  return data
}

async function saveRegistry(registry: RegistryFile): Promise<void> {
  const file = p.pluginRegistry()
  await writeJsonAtomic(file, registry)
  registryCache.delete(file)
}

export function currentApprovedVersion(record: CommunityPluginRecord): CommunityPluginVersion | null {
  let best: CommunityPluginVersion | null = null
  for (const version of record.versions) {
    if (version.status !== 'approved') continue
    const at = version.reviewedAt ?? version.submittedAt
    const bestAt = best ? best.reviewedAt ?? best.submittedAt : -1
    if (!best || at >= bestAt) best = version
  }
  return best
}

/** The public manifest for one exact approved version, or the current approved one. */
export function manifestForVersion(
  record: CommunityPluginRecord,
  version?: string,
): PluginManifest | null {
  if (record.delistedAt) return null
  let chosen: CommunityPluginVersion | null
  if (version === undefined) {
    chosen = currentApprovedVersion(record)
  } else {
    chosen =
      record.versions.find((entry) => entry.version === version && entry.status === 'approved') ??
      null
  }
  if (!chosen) return null
  return { ...record.manifest, version: chosen.version }
}

export async function getCommunityPluginRecord(
  pluginId: string,
): Promise<CommunityPluginRecord | null> {
  if (!isCommunityPluginId(pluginId)) return null
  return (await loadRegistry()).plugins[pluginId] ?? null
}

export async function listCommunityPluginRecords(): Promise<CommunityPluginRecord[]> {
  return Object.values((await loadRegistry()).plugins).sort((a, b) => b.createdAt - a.createdAt)
}

export async function listCommunityPluginsByAuthor(
  username: string,
): Promise<CommunityPluginRecord[]> {
  return (await listCommunityPluginRecords()).filter(
    (record) => record.authorUsername === username,
  )
}

export async function listApprovedCommunityPlugins(): Promise<PluginManifest[]> {
  return (await listCommunityPluginRecords()).flatMap((record) => {
    const manifest = manifestForVersion(record)
    return manifest ? [manifest] : []
  })
}

/** Approved plugins keyed by id, for portal rendering and the layout studio catalog. */
export async function approvedCommunityPluginMap(): Promise<Map<string, PluginManifest>> {
  return new Map(
    (await listApprovedCommunityPlugins()).map((plugin) => [plugin.id, plugin] as const),
  )
}

export interface ApprovedCommunityPluginEntry {
  manifest: PluginManifest
  originSpaceId: string
  authorUsername: string
}

/** Library rows for the community settings page. */
export async function listApprovedCommunityPluginEntries(): Promise<
  ApprovedCommunityPluginEntry[]
> {
  return (await listCommunityPluginRecords()).flatMap((record) => {
    const manifest = manifestForVersion(record)
    return manifest
      ? [{ manifest, originSpaceId: record.originSpaceId, authorUsername: record.authorUsername }]
      : []
  })
}

export async function resolveCommunityPluginManifest(
  pluginId: string,
  version?: string,
): Promise<PluginManifest | null> {
  const record = await getCommunityPluginRecord(pluginId)
  if (!record) return null
  return manifestForVersion(record, version)
}

export async function getCommunityPluginCode(
  pluginId: string,
  version: string,
): Promise<string | null> {
  if (!isCommunityPluginId(pluginId) || !COMMUNITY_PLUGIN_VERSION_RE.test(version)) return null
  try {
    const code = await fs.readFile(p.pluginPackage(pluginId, version), 'utf8')
    return code.slice(0, COMMUNITY_PLUGIN_CODE_MAX)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

function charLength(value: string): number {
  return [...value].length
}

function assertText(value: unknown, field: string, max: number, min = 1): string {
  if (typeof value !== 'string') throw new Error(`invalid_${field}`)
  const trimmed = value.trim()
  if (charLength(trimmed) < min || charLength(trimmed) > max) throw new Error(`invalid_${field}`)
  return trimmed
}

function normalizePermissions(raw: unknown): Permission[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new Error('invalid_permissions')
  const out: Permission[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') throw new Error('invalid_permissions')
    if (!COMMUNITY_PLUGIN_PERMISSIONS.includes(entry as Permission)) {
      throw new Error('invalid_permissions')
    }
    const permission = entry as Permission
    if (!out.includes(permission)) out.push(permission)
  }
  return out
}

export interface SubmitCommunityPluginInput {
  actor: string
  /** Used when creating a plugin; ignored (and must match) for later versions. */
  communityId: string
  /** Present when submitting a new version of an existing plugin. */
  pluginId?: string
  name: string
  description: string
  version: string
  icon: string
  permissions: unknown
  code: string
}

/**
 * Submit a new plugin, or a new version of one the caller already owns. The code package
 * is written immediately; the version stays pending until a site admin approves it.
 */
export async function submitCommunityPlugin(
  input: SubmitCommunityPluginInput,
): Promise<{ pluginId: string; version: string; originSpaceId: string }> {
  const version = typeof input.version === 'string' ? input.version.trim() : ''
  if (!COMMUNITY_PLUGIN_VERSION_RE.test(version)) throw new Error('invalid_version')
  const code = typeof input.code === 'string' ? input.code : ''
  if (!code.trim()) throw new Error('empty_code')
  // A NUL byte makes the file binary for grep and some editors; there is no legitimate
  // use for one in an HTML document.
  if (code.includes('\u0000')) throw new Error('invalid_code')
  if (Buffer.byteLength(code, 'utf8') > COMMUNITY_PLUGIN_CODE_MAX) throw new Error('code_too_large')
  if (!COMMUNITY_PLUGIN_ICONS.includes(input.icon as (typeof COMMUNITY_PLUGIN_ICONS)[number])) {
    throw new Error('invalid_icon')
  }
  const permissions = normalizePermissions(input.permissions)

  const registry = await loadRegistry()
  const existing = input.pluginId ? registry.plugins[input.pluginId] : undefined
  if (input.pluginId && !existing) throw new Error('unknown_plugin')
  if (existing && existing.authorUsername !== input.actor) throw new Error('forbidden')

  const originSpaceId = existing?.originSpaceId ?? input.communityId
  if (existing && input.communityId && input.communityId !== originSpaceId) {
    throw new Error('wrong_community')
  }
  if (!originSpaceId) throw new Error('invalid_community')

  const membership = await getMembership(originSpaceId, input.actor)
  if (
    !membership ||
    (membership.role !== 'owner' && membership.role !== 'admin' && membership.role !== 'builder')
  ) {
    throw new Error('forbidden')
  }

  const pluginId = existing?.id ?? newCommunityPluginId()
  const name = existing ? existing.manifest.name : assertText(input.name, 'name', NAME_MAX)
  const description = existing
    ? existing.manifest.description
    : assertText(input.description, 'description', DESCRIPTION_MAX)

  if (existing) {
    if (existing.versions.some((entry) => entry.version === version)) throw new Error('version_exists')
    if (existing.versions.some((entry) => entry.status === 'pending')) throw new Error('version_pending')
    if (existing.versions.length >= VERSIONS_MAX) throw new Error('too_many_versions')
  }

  const manifest: Omit<PluginManifest, 'version'> = {
    id: pluginId,
    name,
    author: input.actor,
    kind: 'community',
    icon: input.icon,
    description,
    surfaces: [
      { type: 'nav', label: name, route: communityPluginRoute(pluginId) },
      { type: 'home-module', slot: 'main', size: 'full' },
    ] satisfies PluginSurface[],
    permissions,
    storage: { scope: 'community', quotaBytes: COMMUNITY_PLUGIN_STORAGE_BYTES },
    configSchema: { type: 'object', properties: {} },
    visibility: { default: 'members', max: 'members' },
    supportsAnonymous: false,
    core: false,
  }

  const packageFile = p.pluginPackage(pluginId, version)
  await fs.mkdir(path.dirname(packageFile), { recursive: true })
  const tmp = `${packageFile}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, code, 'utf8')
  await fs.rename(tmp, packageFile)

  await withLock(p.pluginRegistry(), async () => {
    const latest = await loadRegistry()
    const record = latest.plugins[pluginId]
    if (existing) {
      if (!record) throw new Error('unknown_plugin')
      if (record.versions.some((entry) => entry.version === version)) throw new Error('version_exists')
      if (record.versions.some((entry) => entry.status === 'pending')) throw new Error('version_pending')
      record.versions.push({ version, status: 'pending', submittedAt: Date.now() })
    } else {
      if (record) throw new Error('version_exists')
      latest.plugins[pluginId] = {
        id: pluginId,
        originSpaceId,
        authorUsername: input.actor,
        createdAt: Date.now(),
        manifest,
        versions: [{ version, status: 'pending', submittedAt: Date.now() }],
      }
    }
    await saveRegistry(latest)
  })

  return { pluginId, version, originSpaceId }
}

export type PluginReviewAction = 'approve' | 'reject' | 'delist' | 'restore'

/**
 * Site review. `delist` hides an already-listed plugin from the library and runtime; it
 * is reversible with `restore`. Rejection only applies to a pending version.
 */
export async function reviewCommunityPlugin(input: {
  pluginId: string
  action: PluginReviewAction
  actor: string
  version?: string
  note?: string
}): Promise<void> {
  if (!isCommunityPluginId(input.pluginId)) throw new Error('unknown_plugin')
  await withLock(p.pluginRegistry(), async () => {
    const registry = await loadRegistry()
    const record = registry.plugins[input.pluginId]
    if (!record) throw new Error('unknown_plugin')
    const now = Date.now()

    if (input.action === 'delist') {
      record.delistedAt = now
      await saveRegistry(registry)
      return
    }
    if (input.action === 'restore') {
      record.delistedAt = null
      await saveRegistry(registry)
      return
    }

    const version = input.version
    if (typeof version !== 'string' || !COMMUNITY_PLUGIN_VERSION_RE.test(version)) {
      throw new Error('invalid_version')
    }
    const target = record.versions.find(
      (entry) => entry.version === version && entry.status === 'pending',
    )
    if (!target) throw new Error('not_pending')

    if (input.action === 'approve') {
      target.status = 'approved'
      target.reviewedAt = now
      target.reviewedBy = input.actor
      delete target.note
      // Approval also puts a previously delisted plugin back? No: delisting is an
      // explicit site decision. The reviewer must use `restore` for that.
    } else if (input.action === 'reject') {
      target.status = 'rejected'
      target.reviewedAt = now
      target.reviewedBy = input.actor
      const note = typeof input.note === 'string' ? input.note.trim() : ''
      if (note) target.note = note.slice(0, NOTE_MAX)
    } else {
      throw new Error('invalid_action')
    }
    await saveRegistry(registry)
  })
}

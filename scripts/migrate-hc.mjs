#!/usr/bin/env node
/**
 * HC → HiComu migration (M3).
 *
 * Reads an HC data directory (the "export": users.json, blog.json, qa.json,
 * programs.json, program-data.json, program-shared.json, blog-images.json,
 * qa-media/), cleans it, and rebuilds it inside one private HiComu community.
 *
 * Rules that matter:
 *   - never copy HC files verbatim; data is re-shaped into HiComu's per-space shards
 *   - idempotent: re-running does not duplicate content, users or programs
 *   - never overwrites an existing HiComu account; conflicts get a suffix or are skipped
 *   - passwords are copied (same scrypt algorithm), so users keep their old password
 *   - DMs: only real user-to-user (`direct`) conversations whose participants were both
 *     migrated; AI/notice/letter/local contacts and favourite/clipboard/focus data are
 *     NOT migrated (the report says so)
 *
 * DM history is migrated in full by default. A time window is opt-in: any of
 * `--dm-days 30` / `--dm-since <date>` / `--dm-anchor latest|now` narrows it, and
 * `--dm-messages-only` then drops messages outside that window. Without a window the
 * whole conversation is kept. `--dm-skip` turns DM migration off.
 *
 * Usage:
 *   node scripts/migrate-hc.mjs --from /path/to/hc/data --data /path/to/hicomu/data \
 *     [--slug hc] [--name "HEZ Center"] [--owner <owner>] [--conflict rename|skip] [--dry-run] \
 *     [--dm-skip] [--dm-days 30] [--dm-anchor latest|now] [--dm-since 2026-09-21] [--dm-messages-only]
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto'

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return fallback
  const value = process.argv[index + 1]
  return value && !value.startsWith('--') ? value : fallback
}

function flag(name) {
  return process.argv.includes(`--${name}`)
}

const FROM = path.resolve(arg('from'))
const DATA = path.resolve(arg('data', process.env.HICOMU_DATA_DIR ?? path.join(process.cwd(), 'data')))
const SLUG = arg('slug', 'hc')
const NAME = arg('name', 'HEZ Center')
const OWNER_ARG = arg('owner')
const CONFLICT = arg('conflict', 'rename')
const DRY_RUN = flag('dry-run')
const REPORT_PATH = path.resolve(arg('report', path.join(process.cwd(), `hc-migration-report-${Date.now()}.json`)))

// Direct messages: only real user-to-user threads. All history is migrated by default;
// a time window is opt-in through any of --dm-days / --dm-since / --dm-anchor. When a
// window is requested and no anchor is given, it ends at the newest message IN THE
// EXPORT (not the wall clock: the local snapshot stops in the past).
const DM_SKIP = flag('dm-skip')
const DM_MESSAGES_ONLY = flag('dm-messages-only')
const DM_WINDOWED = ['--dm-days', '--dm-since', '--dm-anchor'].some((name) =>
  process.argv.includes(name),
)
const DM_DAYS = Number(arg('dm-days', '30'))
const DM_SINCE = arg('dm-since')
const DM_ANCHOR = arg('dm-anchor', 'latest')

if (!FROM) {
  console.error('缺少 --from <HC data 目录>')
  process.exit(2)
}
if (CONFLICT !== 'rename' && CONFLICT !== 'skip') {
  console.error('--conflict 只能是 rename 或 skip')
  process.exit(2)
}
if (!DM_SKIP && DM_WINDOWED && !DM_SINCE && (!Number.isFinite(DM_DAYS) || DM_DAYS <= 0)) {
  console.error('--dm-days 必须是正数')
  process.exit(2)
}
if (!DM_SKIP && DM_ANCHOR !== 'latest' && DM_ANCHOR !== 'now') {
  console.error('--dm-anchor 只能是 latest（导出数据的最新消息）或 now')
  process.exit(2)
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw new Error(`读取 ${file} 失败：${error.message}`)
  }
}

async function writeJson(file, value) {
  if (DRY_RUN) return
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8')
  await fs.rename(tmp, file)
}

async function appendJsonl(file, rows) {
  if (DRY_RUN || rows.length === 0) return
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.appendFile(file, rows.map((row) => JSON.stringify(row)).join('\n') + '\n', 'utf8')
}

async function writeJsonlAtomic(file, rows) {
  if (DRY_RUN) return
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(
    tmp,
    rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length > 0 ? '\n' : ''),
    'utf8',
  )
  await fs.rename(tmp, file)
}

async function readJsonl(file) {
  try {
    return (await fs.readFile(file, 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

function hex32(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

/** Stable pseudo-UUID for a migrated image, so re-runs reuse the same file name. */
function mediaName(scope, id, ext) {
  const h = hex32(`${scope}:${id}`)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}.${ext}`
}

function extForMime(mime) {
  if (mime === 'image/png') return 'png'
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg'
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/gif') return 'gif'
  return null
}

function sniffImage(bytes) {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return 'png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    return 'webp'
  }
  if (bytes.length >= 6) {
    const header = bytes.toString('ascii', 0, 6)
    if (header === 'GIF87a' || header === 'GIF89a') return 'gif'
  }
  return null
}

function clipChars(value, max) {
  const chars = [...String(value ?? '')]
  return chars.length > max ? chars.slice(0, max).join('') : chars.join('')
}

const AVATAR_COLORS = [
  '#e57373', '#64b5f6', '#81c784', '#ffb74d', '#9575cd',
  '#4db6ac', '#f06292', '#a1887f', '#4fc3f7', '#7986cb',
]

function avatarColorOf(name) {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]
}

function validHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
}

const USERNAME_RE = /^[a-z0-9_]{3,24}$/
/** Object keys that would hit a prototype when used as a plain-object key. */
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function normalizeUsername(raw) {
  const original = String(raw ?? '').trim().toLowerCase()
  let name = original.replace(/[^a-z0-9_]+/g, '_')
  name = name.replace(/_+/g, '_').replace(/^_+|_+$/g, '')
  // A name that lost non-ASCII characters (e.g. Chinese) would otherwise shrink to
  // bare digits and look like nothing the owner ever used. Keep a visible hc_ prefix.
  if (/[^\x00-\x7F]/.test(original) && !name.startsWith('hc_')) name = `hc_${name}`
  // Pure-Chinese names collapse to `hc_`; a stable hash keeps them distinct instead of
  // making dozens of accounts fight over the same base (real HC data has many).
  if (name.replace(/_/g, '').length < 3) name = `hc_${hex32(original).slice(0, 8)}`
  if (name.length > 24) name = name.slice(0, 24).replace(/_+$/g, '')
  if (PROTOTYPE_KEYS.has(name)) name = `hc_${name}`
  if (name.length < 3) name = `hc_${name}`.slice(0, 24)
  return USERNAME_RE.test(name) ? name : `hc_${hex32(raw).slice(0, 8)}`
}

function suffixName(base, suffix, max) {
  const room = Math.max(1, max - [...suffix].length)
  return `${clipChars(base, room)}${suffix}`
}

// ---------------------------------------------------------------------------
// Load source + destination
// ---------------------------------------------------------------------------

const hcUsersFile = await readJson(path.join(FROM, 'users.json'), { users: [] })
const hcUsers = Array.isArray(hcUsersFile.users) ? hcUsersFile.users : []
const hcBlog = await readJson(path.join(FROM, 'blog.json'), { posts: [] })
const hcBlogPosts = Array.isArray(hcBlog.posts) ? hcBlog.posts : []
const hcQa = await readJson(path.join(FROM, 'qa.json'), { questions: [] })
const hcQuestions = Array.isArray(hcQa.questions) ? hcQa.questions : []
const hcChatRoom = await readJson(path.join(FROM, 'chat-room.json'), { messages: [] })
const hcChatMessages = Array.isArray(hcChatRoom.messages) ? hcChatRoom.messages : []
const hcProgramsFile = await readJson(path.join(FROM, 'programs.json'), { programs: [] })
const hcPrograms = Array.isArray(hcProgramsFile.programs) ? hcProgramsFile.programs : []
const hcProgramData = await readJson(path.join(FROM, 'program-data.json'), { users: {} })
const hcProgramShared = await readJson(path.join(FROM, 'program-shared.json'), { programs: {} })
const hcBlogImages = await readJson(path.join(FROM, 'blog-images.json'), { images: [] })
const hcImages = Array.isArray(hcBlogImages.images) ? hcBlogImages.images : []
const hcBlogSocial = await readJson(path.join(FROM, 'blog-social.json'), {
  comments: {},
  likes: {},
  follows: {},
})
const hcQaFollows = await readJson(path.join(FROM, 'qa-follows.json'), { users: {} })
const hcAnnouncement = await readJson(path.join(FROM, 'announcement.json'), { announcement: null })

const usersPath = path.join(DATA, 'users.json')
const spacesPath = path.join(DATA, 'spaces.json')
const userCommunitiesPath = path.join(DATA, 'user-communities.json')
const spaceInvitesPath = path.join(DATA, 'space-invites.json')

const migrationStatePath = path.join(DATA, 'hc-migration.json')
const migrationState = await readJson(migrationStatePath, { version: 1, users: {}, communityId: null })
const destUsersFile = await readJson(usersPath, { users: [] })
const destUsers = Array.isArray(destUsersFile.users) ? destUsersFile.users : []
const destSpacesFile = await readJson(spacesPath, { spaces: [] })
const destSpaces = Array.isArray(destSpacesFile.spaces) ? destSpacesFile.spaces : []
const destUserCommunities = await readJson(userCommunitiesPath, { map: {} })
const destSpaceInvites = await readJson(spaceInvitesPath, { invites: [] })

const report = {
  startedAt: new Date().toISOString(),
  dryRun: DRY_RUN,
  source: FROM,
  destination: DATA,
  community: { slug: SLUG, name: NAME, id: null, created: false },
  users: {
    source: hcUsers.length,
    imported: 0,
    skipped: [],
    renamed: [],
    mappings: [],
    aliasBlocked: [],
    aliasShadows: [],
    altOfDropped: [],
    /** Existing accounts whose site role was upgraded on a re-run (owner/admin). */
    rolesUpgraded: 0,
    owner: '',
  },
  content: {
    blog: 0,
    blogSkipped: 0,
    blogSkippedByVisibility: {},
    blogVisibility: { public: 0, secret: 0, private: 0, custom: 0 },
    blogPasswordLost: 0,
    comments: 0,
    commentsHidden: 0,
    likes: 0,
    follows: 0,
    blogSocialSkipped: 0,
    chat: 0,
    chatSkippedRecalled: 0,
    chatSkippedEmpty: 0,
    chatLegacy: 0,
    chatRefsDropped: 0,
    qaQuestions: 0,
    qaFeaturedDropped: 0,
    qaAnswers: 0,
    qaSkipped: 0,
    imagesCopied: 0,
    imagesMissing: [],
  },
  programs: { imported: 0, skipped: 0, dataCells: 0, sharedCells: 0 },
  /** HC's site-wide registration codes, inherited into site-invites.json. */
  siteInvites: { source: 0, imported: 0, alreadyPresent: 0, available: 0 },
  dm: null,
  announcement: 'none',
  dropped: [],
  warnings: [],
}

// ---------------------------------------------------------------------------
// 1. Identity plan
// ---------------------------------------------------------------------------

const identityKeys = new Set()
/**
 * Names that already resolve to one account at login: HC号 + legacy aliases.
 *
 * Display names are deliberately NOT in this set. HC resolved a login by username first
 * and only then by display name, so an old HC username must be allowed to take a name
 * that another account merely uses as its display name. HiComu makes the collision
 * visible because it compares names case-insensitively (HC usernames were exact), but
 * keeping the old username as an alias is what preserves its owner's login.
 */
const loginKeys = new Set()
/** display name → the account that currently shows it (for alias-shadow reporting). */
const displayOwners = new Map()
for (const user of destUsers) {
  identityKeys.add(String(user.username).toLowerCase())
  identityKeys.add(String(user.displayName ?? '').toLowerCase())
  for (const alias of user.loginAliases ?? []) identityKeys.add(String(alias).toLowerCase())
  loginKeys.add(String(user.username).toLowerCase())
  for (const alias of user.loginAliases ?? []) loginKeys.add(String(alias).toLowerCase())
  if (user.displayName) displayOwners.set(String(user.displayName).toLowerCase(), user.username)
}

// Anonymous HC Q&A has no recoverable author (HC stored only an HMAC marker). A single
// archive account owns those rows so nobody sees every migrated question as "我（匿名）".
// It is not a community member and its random password is never printed.
const ARCHIVE_DISPLAY = 'HC 迁移归档'
let archiveUser = destUsers.find((user) => user.displayName === ARCHIVE_DISPLAY)
let archiveUsername = archiveUser?.username ?? ''
if (!archiveUsername) {
  archiveUsername = 'hc_archive'
  let suffix = 1
  while (identityKeys.has(archiveUsername.toLowerCase())) {
    archiveUsername = suffix === 1 ? 'hc_archive_2' : `hc_archive_${suffix}`
    suffix += 1
  }
}
identityKeys.add(archiveUsername.toLowerCase())
identityKeys.add(ARCHIVE_DISPLAY.toLowerCase())
loginKeys.add(archiveUsername.toLowerCase())

const sortedHcUsers = [...hcUsers].sort(
  (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || String(a.username).localeCompare(String(b.username)),
)
const sourceOrder = new Map(sortedHcUsers.map((user, index) => [String(user.username), index]))
const sourceRank = (name) => sourceOrder.get(String(name)) ?? Number.MAX_SAFE_INTEGER

/**
 * Plan names newest-first. HC allowed names that differ only in case, and the same
 * person often registered both; the user's 2026-12-01 rule is to keep the later
 * account's plain name and make the earlier one yield (`_hc` / `（HC）`). Reports and
 * owner selection are restored to the original oldest-first order below.
 */
const planningUsers = [...sortedHcUsers].reverse()

/** old HC username → new HiComu username (or null when skipped) */
const usernameMap = new Map()
const plannedUsers = []

function identityFree(name) {
  return !identityKeys.has(String(name).toLowerCase())
}

/** Re-runs must lift an already-migrated account to its HC site role; never downgrade. */
function upgradeSiteRole(existing, sourceRole) {
  if (!existing) return false
  if (sourceRole === 'owner' && existing.siteRole !== 'owner') {
    existing.siteRole = 'owner'
    return true
  }
  if (sourceRole === 'admin' && existing.siteRole === 'user') {
    existing.siteRole = 'admin'
    return true
  }
  return false
}

for (const hc of planningUsers) {
  const oldName = String(hc.username ?? '')
  if (!oldName) continue

  // Re-runs must recognise the account created by the previous run. Two witnesses:
  // the migration bookkeeping, and the exact password salt/hash (unique to the account).
  const remembered = migrationState.users?.[oldName]
  if (remembered && destUsers.some((user) => user.username === remembered)) {
    const existing = destUsers.find((user) => user.username === remembered)
    if (upgradeSiteRole(existing, hc.role)) report.users.rolesUpgraded += 1
    usernameMap.set(oldName, remembered)
    report.users.skipped.push({ username: oldName, reason: 'already_migrated', username_after: remembered })
    continue
  }
  if (hc.salt && hc.hash) {
    const sameCredentials = destUsers.find(
      (user) => user.passwordSalt === hc.salt && user.passwordHash === hc.hash,
    )
    if (sameCredentials) {
      if (upgradeSiteRole(sameCredentials, hc.role)) report.users.rolesUpgraded += 1
      usernameMap.set(oldName, sameCredentials.username)
      report.users.skipped.push({ username: oldName, reason: 'already_migrated', username_after: sameCredentials.username })
      continue
    }
  }

  const base = normalizeUsername(oldName)
  const rawDisplay = hc.displayName?.trim() || oldName
  const desiredDisplay = clipChars(rawDisplay, 32)

  if (CONFLICT === 'skip' && (!identityFree(base) || !identityFree(desiredDisplay))) {
    usernameMap.set(oldName, null)
    report.users.skipped.push({ username: oldName, reason: 'username_or_display_name_taken' })
    continue
  }

  let username = base
  let counter = 1
  while (!identityFree(username)) {
    username = suffixName(base, counter === 1 ? '_hc' : `_hc${counter}`, 24)
    counter += 1
    if (counter > 50) throw new Error(`无法为 ${oldName} 找到空闲的 HC号`)
  }

  let displayName = desiredDisplay
  counter = 1
  while (!identityFree(displayName)) {
    displayName = suffixName(desiredDisplay, counter === 1 ? '（HC）' : `（HC${counter}）`, 32)
    counter += 1
    if (counter > 50) throw new Error(`无法为 ${oldName} 找到空闲的用户名`)
  }

  const loginAliases = []
  if (oldName.toLowerCase() !== username.toLowerCase()) {
    if (loginKeys.has(oldName.toLowerCase())) {
      // Some other account's HC号 or alias already owns this login name. HiComu's login
      // lookup tries HC号 first and then aliases, so an alias here would be ambiguous
      // (or unreachable). Keep the new HC号 in the report so the owner can be told.
      report.users.aliasBlocked.push({ from: oldName, username, displayName })
    } else {
      // Keep the old name even when it equals the display name: the owner may edit
      // their display name later, and without this alias that old login name would
      // silently stop working.
      loginAliases.push(oldName)
      loginKeys.add(oldName.toLowerCase())
      identityKeys.add(oldName.toLowerCase())
      const shadowedUser = displayOwners.get(oldName.toLowerCase())
      if (shadowedUser && shadowedUser !== username) {
        report.users.aliasShadows.push({
          from: oldName,
          username,
          displayName,
          shadows: shadowedUser,
        })
      }
    }
  }

  identityKeys.add(username.toLowerCase())
  identityKeys.add(displayName.toLowerCase())
  loginKeys.add(username.toLowerCase())
  displayOwners.set(displayName.toLowerCase(), username)
  usernameMap.set(oldName, username)

  if (username !== oldName || displayName !== rawDisplay) {
    report.users.renamed.push({
      from: oldName,
      username,
      displayName,
      usernameChanged: username !== oldName,
      displayNameChanged: displayName !== rawDisplay,
    })
  }
  report.users.mappings.push({ from: oldName, username, displayName })

  plannedUsers.push({
    sourceUsername: oldName,
    sourceRole: hc.role,
    username,
    displayName,
    ...(loginAliases.length > 0 ? { loginAliases } : {}),
    avatarColor: validHexColor(hc.avatarColor) ? hc.avatarColor.toLowerCase() : avatarColorOf(displayName),
    passwordHash: String(hc.hash ?? ''),
    passwordSalt: String(hc.salt ?? ''),
    // HC's `owner` keeps the site owner role; admins stay admins, not owners.
    siteRole:
      hc.role === 'owner' ? 'owner' : hc.role === 'admin' ? 'admin' : 'user',
    createdAt: typeof hc.createdAt === 'number' ? hc.createdAt : Date.now(),
    lastSeenAt: typeof hc.lastSeenAt === 'number' ? hc.lastSeenAt : (typeof hc.createdAt === 'number' ? hc.createdAt : Date.now()),
    avatarImage: null,
  })

  if (hc.altOf) {
    report.users.altOfDropped.push({ username: oldName, altOf: hc.altOf })
  }
}

plannedUsers.sort((a, b) => sourceRank(a.sourceUsername) - sourceRank(b.sourceUsername))
report.users.mappings.sort((a, b) => sourceRank(a.from) - sourceRank(b.from))
report.users.renamed.sort((a, b) => sourceRank(a.from) - sourceRank(b.from))

function mapUser(name) {
  if (usernameMap.has(name)) return usernameMap.get(name)
  // A content author that never appeared in users.json: only reuse an exact existing HC号.
  const existing = destUsers.find((user) => user.username === name)
  return existing ? existing.username : null
}

const existingCommunityBySlug = destSpaces.find((space) => space.kind === 'community' && space.slug === SLUG)
const existingCommunityById = migrationState.communityId
  ? destSpaces.find((space) => space.id === migrationState.communityId)
  : null
const ownerCandidate =
  OWNER_ARG ||
  plannedUsers.find((user) => user.sourceRole === 'owner')?.username ||
  plannedUsers.find((user) => user.siteRole === 'admin')?.username ||
  existingCommunityBySlug?.ownerUsername ||
  existingCommunityById?.ownerUsername ||
  report.users.mappings[0]?.username ||
  Object.values(migrationState.users ?? {})[0] ||
  ''
if (!ownerCandidate) {
  console.error('HC 数据里没有可用的用户，无法确定社区站主；用 --owner 指定一个已有的 HiComu HC号')
  process.exit(2)
}
report.users.owner = ownerCandidate

// ---------------------------------------------------------------------------
// 2. Users
// ---------------------------------------------------------------------------

for (const user of plannedUsers) {
  if (!user.passwordHash || !user.passwordSalt) {
    report.users.skipped.push({ username: user.sourceUsername, reason: 'missing_password_hash' })
    usernameMap.set(user.sourceUsername, null)
    continue
  }
  if (destUsers.some((entry) => entry.username === user.username)) {
    report.users.skipped.push({ username: user.sourceUsername, reason: 'already_exists' })
    usernameMap.set(user.sourceUsername, null)
    continue
  }
  const { sourceUsername: _source, sourceRole: _role, ...record } = user
  destUsers.push(record)
  report.users.imported += 1
if (record.loginAliases?.length) report.users.aliasCount = (report.users.aliasCount ?? 0) + 1
}

if (!destUsers.some((user) => user.username === ownerCandidate)) {
  console.error(`站主 ${ownerCandidate} 不在迁移后的用户里（可能被跳过）；用 --owner 指定一个可用账号`)
  process.exit(2)
}

if (!archiveUser) {
  const salt = randomBytes(16).toString('hex')
  const passwordHash = scryptSync(randomBytes(32).toString('hex'), salt, 64).toString('hex')
  destUsers.push({
    username: archiveUsername,
    displayName: ARCHIVE_DISPLAY,
    avatarColor: '#a1887f',
    passwordHash,
    passwordSalt: salt,
    siteRole: 'user',
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
    avatarImage: null,
  })
  report.users.archive = archiveUsername
}

/**
 * Login self-check, mirroring `lookupLogin` in lib/users.ts: HC号 first, then legacy
 * aliases, then display name. Every source account that has credentials must still be
 * reachable by its OLD HC username; otherwise that person cannot get in after the move.
 *
 * Landing on a different account is tolerated but reported: it is the case-collision
 * rule (the later account keeps the plain name), and the owner must be told the new
 * login. This check exists so a future snapshot cannot silently lock someone out.
 */
function loginIdentity(value) {
  return String(value ?? '').trim().toLowerCase()
}

function lookupPlanned(users, identifier) {
  const key = loginIdentity(identifier)
  if (!key) return { kind: 'none' }
  const byId = users.find((user) => loginIdentity(user.username) === key)
  if (byId) return { kind: 'user', user: byId }
  const byAlias = users.filter((user) =>
    (user.loginAliases ?? []).some((alias) => loginIdentity(alias) === key),
  )
  if (byAlias.length === 1) return { kind: 'user', user: byAlias[0] }
  if (byAlias.length > 1) return { kind: 'ambiguous' }
  const byDisplay = users.filter((user) => loginIdentity(user.displayName) === key)
  if (byDisplay.length === 0) return { kind: 'none' }
  if (byDisplay.length > 1) return { kind: 'ambiguous' }
  return { kind: 'user', user: byDisplay[0] }
}

const loginAudit = { checked: 0, ownName: 0, shadowed: [], unreachable: [] }
for (const [oldName, mappedUsername] of usernameMap) {
  if (!mappedUsername) continue
  const account = destUsers.find((user) => user.username === mappedUsername)
  if (!account) {
    loginAudit.unreachable.push({ from: oldName, username: mappedUsername, reason: 'account_missing' })
    continue
  }
  loginAudit.checked += 1
  const hit = lookupPlanned(destUsers, oldName)
  if (hit.kind !== 'user') {
    loginAudit.unreachable.push({ from: oldName, username: mappedUsername, reason: hit.kind })
  } else if (hit.user.username === mappedUsername) {
    loginAudit.ownName += 1
  } else {
    loginAudit.shadowed.push({ from: oldName, username: mappedUsername, resolvesTo: hit.user.username })
  }
}
report.users.loginAudit = loginAudit

await writeJson(usersPath, { users: destUsers })

// ---------------------------------------------------------------------------
// 2b. Site invite codes inherited from HC
// ---------------------------------------------------------------------------
//
// HC had one site-wide code per account registration (`boundTo` = the account it created,
// no expiry). HiComu's registration consumes a site invite, so the old codes must come
// along or existing unused codes stop working. Bound codes are imported as spent; unused
// ones stay available. Codes are single-use and never expire here (100 years), matching
// HC. A re-run only adds codes that are not in site-invites.json yet.
const HC_CODE_TTL_MS = 100 * 365 * 24 * 60 * 60 * 1000
const hcInviteFile = await readJson(path.join(FROM, 'invite-codes.json'), { codes: [] })
const hcInviteCodes = Array.isArray(hcInviteFile)
  ? hcInviteFile
  : Array.isArray(hcInviteFile.codes)
    ? hcInviteFile.codes
    : []
const siteInvitesPath = path.join(DATA, 'site-invites.json')
const siteInvitesFile = await readJson(siteInvitesPath, { invites: [] })
if (!Array.isArray(siteInvitesFile.invites)) siteInvitesFile.invites = []
const knownSiteCodes = new Set(siteInvitesFile.invites.map((invite) => invite.code))
const inviteNow = Date.now()
for (const hcCode of hcInviteCodes) {
  if (!hcCode || typeof hcCode.code !== 'string' || hcCode.code.trim() === '') continue
  report.siteInvites.source += 1
  if (knownSiteCodes.has(hcCode.code)) {
    report.siteInvites.alreadyPresent += 1
    continue
  }
  const used = Boolean(hcCode.boundTo)
  siteInvitesFile.invites.push({
    code: hcCode.code,
    createdBy: 'hc-migration',
    createdAt: typeof hcCode.createdAt === 'number' ? hcCode.createdAt : inviteNow,
    expiresAt: inviteNow + HC_CODE_TTL_MS,
    maxUses: 1,
    uses: used ? 1 : 0,
  })
  knownSiteCodes.add(hcCode.code)
  report.siteInvites.imported += 1
  if (!used) report.siteInvites.available += 1
}
if (report.siteInvites.imported > 0) await writeJson(siteInvitesPath, siteInvitesFile)

// ---------------------------------------------------------------------------
// 3. Community + manifest
// ---------------------------------------------------------------------------

const now = Date.now()
let community = destSpaces.find((space) => space.kind === 'community' && space.slug === SLUG)
if (!community) {
  community = {
    id: randomUUID(),
    kind: 'community',
    slug: SLUG,
    name: NAME,
    intro: '从 HC 迁移过来的社区',
    cover: null,
    avatarImage: null,
    ownerUsername: ownerCandidate,
    visibility: 'private',
    templateId: 'hc',
    homeStyle: 'hc',
    theme: { primary: '#1a7f4b', bg: '#faf7f2', surface: '#ffffff', text: '#1f2937', radius: 12 },
    createdAt: now,
    hiddenAt: null,
  }
  destSpaces.push(community)
  report.community.created = true
} else {
  community.name = NAME || community.name
  community.visibility = 'private'
  community.ownerUsername = community.ownerUsername || ownerCandidate
  community.homeStyle ??= 'hc'
}
report.community.id = community.id

const spaceDir = path.join(DATA, 'spaces', community.id)
const manifestPath = path.join(spaceDir, 'manifest.json')
const manifest = await readJson(manifestPath, {
  plugins: [],
  layout: [],
  visibility: 'private',
  theme: community.theme,
})

const pluginVersions = {
  'invite-code': '1.0.0',
  chat: '1.0.0',
  blog: '1.0.0',
  qa: '1.0.0',
  programs: '1.0.0',
  'space-header': '1.0.0',
}
for (const [pluginId, version] of Object.entries(pluginVersions)) {
  if (!manifest.plugins.some((install) => install.id === pluginId)) {
    manifest.plugins.push({ id: pluginId, version, enabled: true, config: {} })
  }
}
manifest.visibility = 'private'
manifest.theme = { primary: '#1a7f4b', bg: '#faf7f2', surface: '#ffffff', text: '#1f2937', radius: 12 }
manifest.joinPluginId = 'invite-code'
manifest.layout = [...new Set(['space-header', 'blog', 'qa', 'programs', 'chat', ...(manifest.layout ?? [])])]
if (!manifest.portal || !Array.isArray(manifest.portal.modules) || manifest.portal.modules.length === 0) {
  manifest.portal = {
    preset: 'hc',
    modules: [
      { id: 'hc-header', pluginId: 'space-header', mode: 'header', limit: 5, config: { style: 'hc', showIntro: true, showMemberCount: true, showCompose: true } },
      { id: 'hc-blog', pluginId: 'blog', mode: 'stream', title: '最新文章', limit: 6, config: { layout: 'grid' } },
      { id: 'hc-qa', pluginId: 'qa', mode: 'stream', title: '问答 · 大家在问', limit: 8, config: { layout: 'list' } },
      { id: 'hc-blog-2', pluginId: 'blog', mode: 'stream', title: '继续阅读', limit: 6, config: { layout: 'grid' } },
      { id: 'hc-programs', pluginId: 'programs', mode: 'stream', title: '小程序', limit: 8, config: { layout: 'grid' } },
      { id: 'hc-blog-rest', pluginId: 'blog', mode: 'stream', title: '更多文章', limit: 20, config: { layout: 'grid' } },
      { id: 'hc-chat', pluginId: 'chat', mode: 'chat', limit: 5, config: {} },
    ],
  }
}
await writeJson(manifestPath, manifest)

const membersPath = path.join(spaceDir, 'members.json')
const membersFile = await readJson(membersPath, { members: [] })
const members = Array.isArray(membersFile.members) ? membersFile.members : []
const memberNames = new Set(members.map((member) => member.username))

// HC admins were global moderators; community #1 is the old site, so keep them as
// community admins (the siteRole mapping is separate).
const hcAdminUsernames = new Set()
for (const hc of hcUsers) {
  if (hc.role !== 'owner' && hc.role !== 'admin') continue
  const mapped = usernameMap.get(String(hc.username ?? ''))
  if (mapped) hcAdminUsernames.add(mapped)
}

const allImported = [ownerCandidate, ...report.users.mappings.map((mapping) => mapping.username)]
for (const username of new Set(allImported)) {
  if (!username) continue
  if (!destUsers.some((user) => user.username === username)) continue
  const existing = members.find((member) => member.username === username)
  if (existing) {
    if (username !== ownerCandidate && existing.role !== 'owner' && hcAdminUsernames.has(username)) {
      existing.role = 'admin'
    }
    continue
  }
  const role =
    username === ownerCandidate ? 'owner' : hcAdminUsernames.has(username) ? 'admin' : 'member'
  members.push({ spaceId: community.id, username, role, joinedAt: now })
  memberNames.add(username)
}
await writeJson(membersPath, { members })

destUserCommunities.map ??= {}
for (const username of memberNames) {
  const ids = destUserCommunities.map[username] ?? []
  if (!ids.includes(community.id)) destUserCommunities.map[username] = [...ids, community.id]
}
await writeJson(userCommunitiesPath, destUserCommunities)

// One invite code on first migration; re-runs keep whatever exists.
if (!Array.isArray(destSpaceInvites.invites)) destSpaceInvites.invites = []
if (!destSpaceInvites.invites.some((invite) => invite.spaceId === community.id)) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)]
  destSpaceInvites.invites.push({
    code,
    spaceId: community.id,
    createdBy: ownerCandidate,
    expiresAt: now + 365 * 24 * 60 * 60 * 1000,
    maxUses: 1000,
    uses: 0,
  })
  report.community.inviteCode = code
}
await writeJson(spaceInvitesPath, destSpaceInvites)

await writeJson(spacesPath, { spaces: destSpaces })

// HC's site announcement has no title; keep it as a disabled draft so the old farewell
// is not shoved in everyone's face on first boot. The site admin can publish it in
// 设置 → 站点公告.
const announcementPath = path.join(DATA, 'announcement.json')
const existingAnnouncement = await readJson(announcementPath, { version: 1, announcement: null })
const legacyText =
  typeof hcAnnouncement?.announcement?.text === 'string' ? hcAnnouncement.announcement.text.trim() : ''
if (existingAnnouncement.announcement) {
  report.announcement = 'kept-existing'
} else if (legacyText) {
  const updatedAt =
    typeof hcAnnouncement.announcement.updatedAt === 'number'
      ? hcAnnouncement.announcement.updatedAt
      : now
  await writeJson(announcementPath, {
    version: 1,
    announcement: {
      id: `legacy-${updatedAt}`,
      title: '站点公告',
      body: legacyText.slice(0, 4000),
      enabled: false,
      updatedAt,
      updatedBy: 'hc-migration',
    },
  })
  report.announcement = 'imported-draft'
}
if (hcAnnouncement?.announcement?.confirmed) {
  report.dropped.push('站点公告已读确认（HC 按用户名记录；HiComu 弹窗按匿名版本记录）')
}

// ---------------------------------------------------------------------------
// 4. Media helpers
// ---------------------------------------------------------------------------

const mediaDir = path.join(spaceDir, 'media')
const writtenMedia = new Set()

async function writeMediaFile(bytes, name) {
  if (writtenMedia.has(name)) return
  writtenMedia.add(name)
  if (!DRY_RUN) {
    await fs.mkdir(mediaDir, { recursive: true })
    await fs.writeFile(path.join(mediaDir, name), bytes)
  }
  report.content.imagesCopied += 1
}

/** Copy one base64 data URL into the community media directory. */
async function copyDataImage(kind, imageId, data) {
  if (typeof data !== 'string') {
    report.content.imagesMissing.push({ kind, id: imageId })
    return null
  }
  const match = /^data:(image\/[a-z+]+);base64,(.*)$/is.exec(data)
  if (!match) {
    report.content.imagesMissing.push({ kind, id: imageId, reason: 'bad_data_url' })
    return null
  }
  const declared = extForMime(match[1])
  const bytes = Buffer.from(match[2], 'base64')
  const sniffed = sniffImage(bytes)
  if (!declared || !sniffed || declared !== sniffed) {
    report.content.imagesMissing.push({ kind, id: imageId, reason: 'unsupported_image' })
    return null
  }
  const name = mediaName(kind, imageId, sniffed)
  await writeMediaFile(bytes, name)
  return `/api/media/${community.id}/${name}`
}

/** Copy a base64 data URL from blog-images.json; returns the HiComu media URL or null. */
async function copyBlogImage(imageId) {
  const image = hcImages.find((entry) => entry.id === imageId)
  if (!image) {
    report.content.imagesMissing.push({ kind: 'blog', id: imageId })
    return null
  }
  return copyDataImage('blog', imageId, image.data)
}

/** Copy a file from data/qa-media; returns the HiComu media URL or null. */
async function copyQaImage(imageId) {
  const safe = path.basename(String(imageId))
  if (safe !== String(imageId)) {
    report.content.imagesMissing.push({ kind: 'qa', id: imageId, reason: 'bad_name' })
    return null
  }
  let bytes
  try {
    bytes = await fs.readFile(path.join(FROM, 'qa-media', safe))
  } catch (error) {
    if (error.code === 'ENOENT') {
      report.content.imagesMissing.push({ kind: 'qa', id: imageId })
      return null
    }
    throw error
  }
  const sniffed = sniffImage(bytes)
  if (!sniffed) {
    report.content.imagesMissing.push({ kind: 'qa', id: imageId, reason: 'unsupported_image' })
    return null
  }
  const name = mediaName('qa', imageId, sniffed)
  await writeMediaFile(bytes, name)
  return `/api/media/${community.id}/${name}`
}

const contentDir = path.join(spaceDir, 'content')
const blogLog = path.join(contentDir, 'blog.jsonl')
const qaLog = path.join(contentDir, 'qa.jsonl')
const existingBlogEvents = await readJsonl(blogLog)
const existingBlogIds = new Set(
  existingBlogEvents.filter((event) => event.type === 'create').map((event) => event.item?.id),
)
/**
 * Ids whose current state is hidden, replayed from the log. Re-runs use this to add a
 * missing `hide` event for a comment that HC had already removed (old migrations wrote
 * `hiddenAt: null` and would otherwise resurrect it on every run).
 */
const existingHiddenIds = new Set()
for (const event of existingBlogEvents) {
  if (event.type === 'create' && event.item?.hiddenAt) existingHiddenIds.add(event.item.id)
  else if (event.type === 'hide') existingHiddenIds.add(event.id)
  else if (event.type === 'unhide') existingHiddenIds.delete(event.id)
}
/** post id → the projections comments must inherit. */
const blogPostMeta = new Map(
  existingBlogEvents
    .filter((event) => event.type === 'create' && event.item && !event.item.parentId)
    .map((event) => [
      event.item.id,
      { visibility: event.item.visibility, authorUsername: event.item.authorUsername },
    ]),
)
const existingQaIds = new Set(
  (await readJsonl(qaLog)).filter((event) => event.type === 'create').map((event) => event.item?.id),
)

// ---------------------------------------------------------------------------
// 5. Blogs
// ---------------------------------------------------------------------------

const blogEvents = []
for (const post of hcBlogPosts) {
  if (!post || typeof post.id !== 'string' || typeof post.content !== 'string') continue
  if (existingBlogIds.has(post.id)) continue
  // HC visibility → HiComu:
  //   public → members          (community #1 is private; members are the old site users)
  //   secret → members          (HC's secret was the site-wide chat-room key, i.e. all users)
  //   private / custom → author (only the author sees it; custom viewers/passwords are lost)
  const hcVisibility = post.visibility ?? 'public'
  const visibility =
    hcVisibility === 'public' || hcVisibility === 'secret' ? 'members' : 'author'
  const author = mapUser(post.author)
  if (!author) {
    report.content.blogSkipped += 1
    report.warnings.push(`博客 ${post.id} 的作者 ${post.author} 没有可映射的账号`)
    continue
  }
  report.content.blogVisibility[hcVisibility] =
    (report.content.blogVisibility[hcVisibility] ?? 0) + 1
  if (hcVisibility === 'private' && post.keyHash) report.content.blogPasswordLost += 1

  let body = post.content
  const imageUrlMap = new Map()
  for (const match of body.matchAll(/\/api\/blog\/image\?[^)\s"'<>]*/g)) {
    const idMatch = /[?&]id=([A-Za-z0-9_-]+)/.exec(match[0])
    if (idMatch && !imageUrlMap.has(idMatch[1])) {
      imageUrlMap.set(idMatch[1], await copyBlogImage(idMatch[1]))
    }
  }
  // Rewrite the whole old URL (including any token parameters) to our own media URL.
  body = body.replace(/\/api\/blog\/image\?[^)\s"'<>]*/g, (raw) => {
    const idMatch = /[?&]id=([A-Za-z0-9_-]+)/.exec(raw)
    return (idMatch && imageUrlMap.get(idMatch[1])) || raw
  })

  const hiddenAt = typeof post.hiddenAt === 'number' ? post.hiddenAt : null
  blogEvents.push({
    type: 'create',
    item: {
      id: post.id,
      spaceId: community.id,
      pluginId: 'blog',
      authorUsername: author,
      anonymous: false,
      visibility,
      body,
      media: [],
      createdAt: typeof post.ts === 'number' ? post.ts : now,
      editedAt: typeof post.editedAt === 'number' ? post.editedAt : null,
      hiddenAt,
      ...(hiddenAt ? { hiddenBy: null } : {}),
      title: clipChars(post.title || '（无标题）', 120),
      format: 'markdown',
      category:
        typeof post.category === 'string' && post.category.trim()
          ? clipChars(post.category.trim(), 40)
          : 'essay',
    },
  })
  existingBlogIds.add(post.id)
  blogPostMeta.set(post.id, { visibility, authorUsername: author })
  report.content.blog += 1
}
await appendJsonl(blogLog, blogEvents)

// HC comments/likes/follows. Comments become child Content rows; likes/follows live in
// the space's blog-social store.
const commentEvents = []
for (const [postId, comments] of Object.entries(hcBlogSocial.comments ?? {})) {
  const meta = blogPostMeta.get(postId)
  if (!meta || !Array.isArray(comments)) {
    if (Array.isArray(comments) && comments.length > 0) report.content.blogSocialSkipped += comments.length
    continue
  }
  for (const comment of comments) {
    if (!comment || typeof comment.id !== 'string' || typeof comment.content !== 'string') continue
    const author = mapUser(comment.author)
    if (!author) {
      report.content.blogSocialSkipped += 1
      report.warnings.push(`博客评论 ${comment.id} 的作者 ${comment.author} 没有可映射的账号`)
      continue
    }
    // HC's `removedAt` is a soft delete. It must become a hidden Content row, not a
    // visible one — otherwise a deleted comment looks alive again after the move.
    const removedAt = typeof comment.removedAt === 'number' ? comment.removedAt : null
    if (existingBlogIds.has(comment.id)) {
      // Repair comments migrated before removedAt was mapped. Append one hide event;
      // the kernel replays it and moderators can still restore it.
      if (removedAt && !existingHiddenIds.has(comment.id)) {
        commentEvents.push({ type: 'hide', id: comment.id, at: removedAt, by: author })
        existingHiddenIds.add(comment.id)
        report.content.commentsHidden += 1
      }
      continue
    }
    commentEvents.push({
      type: 'create',
      item: {
        id: comment.id,
        spaceId: community.id,
        pluginId: 'blog',
        authorUsername: author,
        anonymous: false,
        visibility: meta.visibility,
        body: String(comment.content),
        media: [],
        createdAt: typeof comment.ts === 'number' ? comment.ts : now,
        editedAt: null,
        hiddenAt: removedAt,
        ...(removedAt ? { hiddenBy: author } : {}),
        parentId: postId,
        format: 'plain',
      },
    })
    if (removedAt) report.content.commentsHidden += 1
    existingBlogIds.add(comment.id)
    report.content.comments += 1
  }
}
await appendJsonl(blogLog, commentEvents)

const blogSocialPath = path.join(spaceDir, 'blog-social.json')
const blogSocial = await readJson(blogSocialPath, { version: 1, likes: {}, follows: {} })
blogSocial.likes ??= {}
blogSocial.follows ??= {}
for (const [postId, users] of Object.entries(hcBlogSocial.likes ?? {})) {
  if (!blogPostMeta.has(postId) || !Array.isArray(users) || blogSocial.likes[postId]) continue
  const mapped = [...new Set(users.map((user) => mapUser(String(user))).filter(Boolean))]
  if (mapped.length > 0) {
    blogSocial.likes[postId] = mapped
    report.content.likes += mapped.length
  }
}
for (const [oldUser, postIds] of Object.entries(hcBlogSocial.follows ?? {})) {
  const user = mapUser(oldUser)
  if (!user || !Array.isArray(postIds) || blogSocial.follows[user]) continue
  const ids = [...new Set(postIds.filter((id) => typeof id === 'string' && blogPostMeta.has(id)))]
  if (ids.length > 0) {
    blogSocial.follows[user] = ids
    report.content.follows += ids.length
  }
}
await writeJson(blogSocialPath, blogSocial)

// ---------------------------------------------------------------------------
// 5b. Group chat (HC's site-wide room → community #1's chat plugin)
// ---------------------------------------------------------------------------

const chatLog = path.join(spaceDir, 'chat.jsonl')
const existingChat = await readJsonl(chatLog)
const existingChatIds = new Set(existingChat.map((message) => message.id).filter(Boolean))

const chatLookup = new Map()
for (const hc of hcUsers) {
  const mapped = usernameMap.get(String(hc.username ?? ''))
  if (!mapped) continue
  for (const key of [hc.username, hc.displayName]) {
    if (typeof key === 'string' && key.trim() !== '') chatLookup.set(key.trim().toLowerCase(), mapped)
  }
}
for (const mapping of report.users.mappings) {
  chatLookup.set(mapping.username.toLowerCase(), mapping.username)
  chatLookup.set(mapping.displayName.toLowerCase(), mapping.username)
}

function chatSender(nickname) {
  const raw = String(nickname ?? '').trim()
  const mapped = raw ? chatLookup.get(raw.toLowerCase()) : undefined
  if (mapped) return { from: mapped }
  // Deleted users, guests and the old AI bot have no account here. Keep their display
  // name on the message; storage points at the shared archive account.
  return { from: archiveUsername, legacyFrom: raw || '匿名' }
}

const chatEvents = []
for (const message of [...hcChatMessages].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0))) {
  if (!message || typeof message.id !== 'string' || message.id === '') continue
  if (existingChatIds.has(message.id)) continue
  if (message.recalled) {
    report.content.chatSkippedRecalled += 1
    continue
  }
  const sender = chatSender(message.nickname)
  const media = []
  for (const [index, data] of (Array.isArray(message.images) ? message.images : []).entries()) {
    const url = await copyDataImage('chat', `${message.id}-${index}`, data)
    if (url) media.push(url)
  }
  const body = clipChars(message.content ?? '', 4000)
  if (body === '' && media.length === 0) {
    report.content.chatSkippedEmpty += 1
    continue
  }
  const event = {
    id: message.id,
    from: sender.from,
    body,
    ts: typeof message.ts === 'number' ? message.ts : now,
    ...(media.length > 0 ? { media: media.slice(0, 9) } : {}),
    ...(sender.legacyFrom ? { legacyFrom: sender.legacyFrom } : {}),
  }
  if (message.quote && typeof message.quote === 'object') {
    event.quote = {
      id: String(message.quote.id ?? ''),
      author: String(message.quote.nickname ?? '匿名'),
      excerpt: clipChars(message.quote.content ?? '', 120),
    }
  }
  if (message.forward && typeof message.forward.from === 'string') {
    event.forward = { from: message.forward.from }
  }
  if (message.ref) report.content.chatRefsDropped += 1
  if (sender.legacyFrom) report.content.chatLegacy += 1
  chatEvents.push(event)
  existingChatIds.add(message.id)
  report.content.chat += 1
}
await appendJsonl(chatLog, chatEvents)

// Historical messages must not arrive as tens of thousands of unread rows. Mark every
// member read up to the newest imported message; anything they send later is unread.
const latestChatTs = hcChatMessages.reduce(
  (latest, message) => (typeof message.ts === 'number' && message.ts > latest ? message.ts : latest),
  0,
)
if (latestChatTs > 0) {
  const readMarksPath = `${chatLog}.read.json`
  const readMarks = await readJson(readMarksPath, { readAt: {} })
  readMarks.readAt ??= {}
  for (const member of members) {
    readMarks.readAt[member.username] = Math.max(readMarks.readAt[member.username] ?? 0, latestChatTs)
  }
  await writeJson(readMarksPath, readMarks)
}

// ---------------------------------------------------------------------------
// 6. Q&A
// ---------------------------------------------------------------------------

const qaEvents = []
const ownerForQa = archiveUsername

for (const question of hcQuestions) {
  if (!question || typeof question.id !== 'string' || typeof question.content !== 'string') continue
  if (existingQaIds.has(question.id)) continue
  const hiddenAt =
    typeof question.hiddenAt === 'number'
      ? question.hiddenAt
      : typeof question.revokedAt === 'number'
        ? question.revokedAt
        : null
  const media = []
  for (const imageId of question.images ?? []) {
    const url = await copyQaImage(imageId)
    if (url) media.push(url)
  }
  qaEvents.push({
    type: 'create',
    item: {
      id: question.id,
      spaceId: community.id,
      pluginId: 'qa',
      authorUsername: ownerForQa,
      anonymous: true,
      visibility: 'members',
      body: question.content,
      media,
      createdAt: typeof question.ts === 'number' ? question.ts : now,
      editedAt: null,
      hiddenAt,
      ...(hiddenAt ? { hiddenBy: null } : {}),
      title: clipChars(question.content, 120) || '（无标题）',
      format: 'plain',
      category:
        typeof question.category === 'string' && question.category.trim()
          ? clipChars(question.category.trim(), 40)
          : 'other',
      ...(typeof question.featuredAt === 'number' ? { featuredAt: question.featuredAt } : {}),
    },
  })
  existingQaIds.add(question.id)
  report.content.qaQuestions += 1

  for (const answer of question.answers ?? []) {
    if (!answer || typeof answer.id !== 'string' || typeof answer.content !== 'string') continue
    if (existingQaIds.has(answer.id)) continue
    const answerHidden =
      typeof answer.hiddenAt === 'number'
        ? answer.hiddenAt
        : typeof answer.revokedAt === 'number'
          ? answer.revokedAt
          : typeof answer.opHiddenAt === 'number'
            ? answer.opHiddenAt
            : null
    const answerMedia = []
    for (const imageId of answer.images ?? []) {
      const url = await copyQaImage(imageId)
      if (url) answerMedia.push(url)
    }
    qaEvents.push({
      type: 'create',
      item: {
        id: answer.id,
        spaceId: community.id,
        pluginId: 'qa',
        authorUsername: ownerForQa,
        anonymous: true,
        visibility: 'members',
        body: answer.content,
        media: answerMedia,
        createdAt: typeof answer.ts === 'number' ? answer.ts : now,
        editedAt: null,
        hiddenAt: answerHidden,
        ...(answerHidden ? { hiddenBy: null } : {}),
        parentId: question.id,
        format: 'plain',
      },
    })
    existingQaIds.add(answer.id)
    report.content.qaAnswers += 1
  }
}
await appendJsonl(qaLog, qaEvents)

// ---------------------------------------------------------------------------
// 7. Programs + their storage
// ---------------------------------------------------------------------------

const programsPath = path.join(spaceDir, 'programs.json')
const programsFile = await readJson(programsPath, { version: 1, programs: [] })
const programs = Array.isArray(programsFile.programs) ? programsFile.programs : []
const programIds = new Set(programs.map((program) => program.id))

function normalizeProgramVersion(version) {
  const html = typeof version.html === 'string' ? version.html : ''
  const title = clipChars(version.title || '（无标题）', 30)
  return {
    title,
    html,
    ...(typeof version.category === 'string' ? { category: version.category } : {}),
    ts: typeof version.ts === 'number' ? version.ts : now,
    bytes: typeof version.bytes === 'number' ? version.bytes : Buffer.byteLength(html, 'utf8'),
  }
}

for (const program of hcPrograms) {
  if (!program || typeof program !== 'object') continue
  const sourceId = String(program.id ?? program.owner ?? '')
  if (!sourceId) continue
  if (PROTOTYPE_KEYS.has(sourceId)) {
    report.programs.skipped += 1
    report.warnings.push(`小程序 ${sourceId} 的 id 是保留字，未迁移`)
    continue
  }
  const owner = mapUser(program.owner)
  if (!owner) {
    report.programs.skipped += 1
    report.warnings.push(`小程序 ${sourceId} 的作者 ${program.owner} 没有可映射的账号`)
    continue
  }
  if (programIds.has(sourceId)) {
    report.programs.skipped += 1
    continue
  }
  const review = program.lastReview
    ? { ...program.lastReview, by: mapUser(program.lastReview.by) ?? program.lastReview.by }
    : undefined
  programs.push({
    id: sourceId,
    owner,
    ...(program.live ? { live: normalizeProgramVersion(program.live) } : {}),
    ...(program.pending ? { pending: normalizeProgramVersion(program.pending) } : {}),
    ...(review ? { lastReview: review } : {}),
    updatedAt: typeof program.updatedAt === 'number' ? program.updatedAt : now,
    ...(typeof program.hiddenAt === 'number' ? { hiddenAt: program.hiddenAt } : {}),
    ...(program.hiddenBy && mapUser(program.hiddenBy) ? { hiddenBy: mapUser(program.hiddenBy) } : {}),
  })
  programIds.add(sourceId)
  report.programs.imported += 1
}
await writeJson(programsPath, { version: 1, programs })

function mapProgramsNamespace(input) {
  const out = {}
  for (const [oldUser, cells] of Object.entries(input ?? {})) {
    const user = mapUser(oldUser)
    if (!user || typeof cells !== 'object' || cells === null) continue
    for (const [programId, values] of Object.entries(cells)) {
      if (!programIds.has(programId) || typeof values !== 'object' || values === null) continue
      out[user] ??= {}
      out[user][programId] = values
    }
  }
  return out
}

const programDataPath = path.join(spaceDir, 'program-data.json')
const programDataFile = await readJson(programDataPath, { version: 1, users: {} })
programDataFile.users ??= {}
for (const [user, cells] of Object.entries(mapProgramsNamespace(hcProgramData.users))) {
  for (const [programId, values] of Object.entries(cells)) {
    if (programDataFile.users[user]?.[programId]) continue
    programDataFile.users[user] ??= {}
    programDataFile.users[user][programId] = values
    report.programs.dataCells += 1
  }
}
await writeJson(programDataPath, programDataFile)

const programSharedPath = path.join(spaceDir, 'program-shared.json')
const programSharedFile = await readJson(programSharedPath, { version: 1, programs: {} })
programSharedFile.programs ??= {}
for (const [programId, cell] of Object.entries(hcProgramShared.programs ?? {})) {
  if (!programIds.has(programId) || programSharedFile.programs[programId]) continue
  const remap = (item) => ({ ...item, by: mapUser(item.by) ?? item.by })
  programSharedFile.programs[programId] = {
    kv: Object.fromEntries(Object.entries(cell.kv ?? {}).map(([key, item]) => [key, remap(item)])),
    lists: Object.fromEntries(
      Object.entries(cell.lists ?? {}).map(([key, items]) => [key, items.map(remap)]),
    ),
  }
  report.programs.sharedCells += 1
}
await writeJson(programSharedPath, programSharedFile)

// ---------------------------------------------------------------------------
// 7b. Direct messages (recent window, real user-to-user threads only)
// ---------------------------------------------------------------------------

const dmReport = {
  enabled: !DM_SKIP,
  scope: 'direct-real-users',
  window: {
    mode: DM_WINDOWED ? 'window' : 'all',
    anchor: DM_WINDOWED ? (DM_SINCE ? 'explicit' : DM_ANCHOR) : 'all',
    days: DM_WINDOWED ? DM_DAYS : 0,
    cutoff: null,
    latestDirectTs: 0,
  },
  sourceThreads: 0,
  ignoredNonDirect: 0,
  sourceMessages: 0,
  messagesInWindow: 0,
  activeThreads: 0,
  outsideWindow: 0,
  emptyThreads: 0,
  skippedUnmapped: 0,
  skippedUnmappedMessages: 0,
  skippedMalformed: 0,
  skippedRecalled: 0,
  skippedEmpty: 0,
  mediaCopied: 0,
  mediaMissing: [],
  mediaExpired: 0,
  quotes: 0,
  forwards: 0,
  refsDropped: 0,
  migratedThreads: 0,
  mergedConversations: 0,
  messagesMigrated: 0,
  messagesAlreadyPresent: 0,
}
report.dm = dmReport

if (!DM_SKIP) {
  const hcDm = await readJson(path.join(FROM, 'dm.json'), { conversations: [], messages: [] })
  const hcDmConversations = Array.isArray(hcDm.conversations) ? hcDm.conversations : []
  const hcDmMessages = Array.isArray(hcDm.messages) ? hcDm.messages : []

  // Old HC username → the account it became. Exact match first: HC kept `ytl` and `Ytl`
  // apart as two accounts, and the case-insensitive fallback is only for stray casing.
  const dmUserByOld = new Map()
  for (const [oldName, mapped] of usernameMap) {
    if (mapped) dmUserByOld.set(String(oldName), mapped)
  }
  const dmUserByOldLower = new Map()
  for (const [oldName, mapped] of dmUserByOld) {
    const key = oldName.toLowerCase()
    if (!dmUserByOldLower.has(key)) dmUserByOldLower.set(key, mapped)
  }
  function resolveDmUser(name) {
    const raw = String(name ?? '').trim()
    if (!raw) return null
    return dmUserByOld.get(raw) ?? dmUserByOldLower.get(raw.toLowerCase()) ?? null
  }

  /** Old/new HC号 or display name → the display name a quote/forward should show. */
  const dmDisplayOf = new Map()
  for (const hc of hcUsers) {
    const oldName = String(hc.username ?? '')
    const mapped = dmUserByOld.get(oldName)
    if (!mapped) continue
    const dest = destUsers.find((user) => user.username === mapped)
    const display = dest?.displayName ?? String(hc.displayName ?? oldName)
    for (const key of [oldName, hc.displayName, mapped, display]) {
      if (typeof key === 'string' && key.trim() !== '') {
        dmDisplayOf.set(key.trim().toLowerCase(), display)
      }
    }
  }
  function dmDisplayName(value) {
    const raw = String(value ?? '').trim()
    if (!raw) return '匿名'
    return dmDisplayOf.get(raw.toLowerCase()) ?? raw
  }

  const directConversations = []
  const directIds = new Set()
  for (const conversation of hcDmConversations) {
    if (conversation && conversation.kind === 'direct' && typeof conversation.id === 'string') {
      directConversations.push(conversation)
      directIds.add(conversation.id)
    } else {
      dmReport.ignoredNonDirect += 1
    }
  }
  dmReport.sourceThreads = directConversations.length

  const messagesByConversation = new Map()
  let latestDirectTs = 0
  for (const message of hcDmMessages) {
    const conversationId = String(message?.conversationId ?? '')
    if (!directIds.has(conversationId)) continue
    dmReport.sourceMessages += 1
    const ts = typeof message.ts === 'number' ? message.ts : 0
    if (ts > latestDirectTs) latestDirectTs = ts
    const list = messagesByConversation.get(conversationId) ?? []
    list.push(message)
    messagesByConversation.set(conversationId, list)
  }
  dmReport.window.latestDirectTs = latestDirectTs

  let dmCutoff = Number.NEGATIVE_INFINITY
  if (DM_WINDOWED) {
    if (DM_SINCE) {
      const numeric = Number(DM_SINCE)
      dmCutoff = Number.isFinite(numeric) ? numeric : Date.parse(DM_SINCE)
      if (!Number.isFinite(dmCutoff)) {
        console.error(`--dm-since 不是有效日期：${DM_SINCE}`)
        process.exit(2)
      }
    } else {
      const anchor = DM_ANCHOR === 'now' ? Date.now() : latestDirectTs
      dmCutoff = anchor - DM_DAYS * 24 * 60 * 60 * 1000
    }
  }
  dmReport.window.cutoff = DM_WINDOWED ? dmCutoff : null

  for (const message of hcDmMessages) {
    const conversationId = String(message?.conversationId ?? '')
    if (!directIds.has(conversationId)) continue
    if (!DM_WINDOWED || (typeof message.ts === 'number' && message.ts >= dmCutoff)) {
      dmReport.messagesInWindow += 1
    }
  }

  const activeConversations = []
  for (const conversation of directConversations) {
    const messages = messagesByConversation.get(conversation.id) ?? []
    if (messages.length === 0) {
      dmReport.emptyThreads += 1
      continue
    }
    const inWindow =
      !DM_WINDOWED ||
      messages.some((message) => typeof message.ts === 'number' && message.ts >= dmCutoff)
    if (!inWindow) {
      dmReport.outsideWindow += 1
      continue
    }
    dmReport.activeThreads += 1
    activeConversations.push(conversation)
  }

  // One HiComu thread per pair: HC could hold several conversations between the same
  // two people, and HiComu derives the thread id from the pair alone.
  const pairGroups = new Map()
  for (const conversation of activeConversations) {
    const participants = Array.isArray(conversation.participants) ? conversation.participants : []
    if (participants.length !== 2) {
      dmReport.skippedMalformed += 1
      continue
    }
    const mapped = participants.map((name) => resolveDmUser(name))
    if (
      mapped.some((name) => !name) ||
      mapped[0] === mapped[1] ||
      mapped.some((name) => !destUsers.some((user) => user.username === name))
    ) {
      dmReport.skippedUnmapped += 1
      continue
    }
    const pair = [...mapped].sort().join('|')
    let group = pairGroups.get(pair)
    if (!group) {
      const [a, b] = pair.split('|')
      group = { pair, a, b, conversations: [], readAt: new Map(), pinnedUsers: new Set() }
      pairGroups.set(pair, group)
    }
    group.conversations.push(conversation)
    dmReport.mergedConversations += 1
    for (const [oldName, ts] of Object.entries(conversation.readAt ?? {})) {
      const mappedName = resolveDmUser(oldName)
      if (!mappedName || typeof ts !== 'number') continue
      group.readAt.set(mappedName, Math.max(group.readAt.get(mappedName) ?? 0, ts))
    }
    for (const oldName of Array.isArray(conversation.pinnedFor) ? conversation.pinnedFor : []) {
      const mappedName = resolveDmUser(oldName)
      if (mappedName) group.pinnedUsers.add(mappedName)
    }
  }

  const dmIndexPath = path.join(DATA, 'dm-index.json')
  const dmIndexFile = await readJson(dmIndexPath, { threads: [] })
  const dmThreads = Array.isArray(dmIndexFile.threads) ? dmIndexFile.threads : []
  const dmRelationsPath = path.join(DATA, 'dm-relations.json')
  const dmRelationsFile = await readJson(dmRelationsPath, { relations: [] })
  const dmRelations = Array.isArray(dmRelationsFile.relations) ? dmRelationsFile.relations : []
  const chatPrefsPath = path.join(DATA, 'chat-prefs.json')
  const chatPrefsFile = await readJson(chatPrefsPath, { prefs: {} })
  const chatPrefs =
    chatPrefsFile.prefs && typeof chatPrefsFile.prefs === 'object' ? chatPrefsFile.prefs : {}
  const dmMediaRoot = path.join(DATA, 'dm-media')
  const writtenDmMedia = new Set()

  async function copyDmImage(threadId, messageId, index, data) {
    if (typeof data !== 'string') {
      dmReport.mediaMissing.push({ id: messageId, index, reason: 'missing' })
      return null
    }
    const match = /^data:(image\/[a-z+]+);base64,(.*)$/is.exec(data)
    if (!match) {
      dmReport.mediaMissing.push({ id: messageId, index, reason: 'bad_data_url' })
      return null
    }
    const declared = extForMime(match[1].toLowerCase())
    const bytes = Buffer.from(match[2], 'base64')
    const sniffed = sniffImage(bytes)
    if (!declared || !sniffed || declared !== sniffed) {
      dmReport.mediaMissing.push({ id: messageId, index, reason: 'unsupported_image' })
      return null
    }
    // Content-addressed name: the same picture sent twice is stored once per thread.
    const digest = createHash('sha256').update(bytes).digest('hex')
    const name = mediaName(`dm-${threadId}`, digest, sniffed)
    const file = path.join(dmMediaRoot, threadId, name)
    if (!writtenDmMedia.has(file)) {
      writtenDmMedia.add(file)
      let exists = false
      if (!DRY_RUN) {
        try {
          await fs.access(file)
          exists = true
        } catch {
          exists = false
        }
      }
      if (!exists) {
        if (!DRY_RUN) {
          await fs.mkdir(path.dirname(file), { recursive: true })
          await fs.writeFile(file, bytes)
        }
        dmReport.mediaCopied += 1
      }
    }
    return `/api/dm-media/${threadId}/${name}`
  }

  function dmPreview(message) {
    const body = String(message.body ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    if (body) return clipChars(body, 120)
    return Array.isArray(message.media) && message.media.length > 0 ? '[图片]' : '[消息]'
  }

  const pinnedAdds = new Map()
  const migratedAt = Date.now()

  for (const group of pairGroups.values()) {
    const threadId = createHash('sha256').update(group.pair).digest('hex').slice(0, 32)
    const threadFile = path.join(DATA, 'dm', `${threadId}.jsonl`)
    const existingMessages = await readJsonl(threadFile)
    const existingIds = new Set(existingMessages.map((message) => message.id).filter(Boolean))
    const existingThread = dmThreads.find((thread) => thread.id === threadId)

    // Full history of every conversation that is active in the window, unless
    // `--dm-messages-only` was asked for.
    const sourceMessages = []
    for (const conversation of group.conversations) {
      for (const message of messagesByConversation.get(conversation.id) ?? []) {
        if (DM_MESSAGES_ONLY && (typeof message.ts !== 'number' || message.ts < dmCutoff)) continue
        sourceMessages.push(message)
      }
    }
    sourceMessages.sort((left, right) => (left.ts ?? 0) - (right.ts ?? 0))

    const converted = []
    const seenIds = new Set(existingIds)
    for (const message of sourceMessages) {
      const messageId = String(message.id ?? '')
      if (!messageId) continue
      if (seenIds.has(messageId)) {
        dmReport.messagesAlreadyPresent += 1
        continue
      }
      seenIds.add(messageId)
      if (message.recalled) {
        dmReport.skippedRecalled += 1
        continue
      }
      const from = resolveDmUser(message.from)
      if (!from) {
        dmReport.skippedUnmappedMessages += 1
        continue
      }
      const media = []
      if (!message.imagesExpired && Array.isArray(message.images)) {
        for (const [index, data] of message.images.entries()) {
          if (media.length >= 9) break
          const url = await copyDmImage(threadId, messageId, index, data)
          if (url) media.push(url)
        }
      }
      if (message.imagesExpired) dmReport.mediaExpired += 1

      let body = clipChars(typeof message.content === 'string' ? message.content : '', 4000)
      if (body.trim() === '' && media.length === 0) {
        if (message.imagesExpired) {
          body = '[图片已过期]'
        } else if (!message.forward) {
          dmReport.skippedEmpty += 1
          continue
        }
      }
      if (message.forward && typeof message.forward.from === 'string') {
        body = clipChars(`【转发自 ${dmDisplayName(message.forward.from)}】\n${body}`, 4000)
        dmReport.forwards += 1
      }

      const event = { id: messageId, from, body, ts: typeof message.ts === 'number' ? message.ts : 0 }
      if (media.length > 0) event.media = media
      if (message.quote && typeof message.quote === 'object') {
        const excerpt = clipChars(
          String(message.quote.content ?? '')
            .replace(/\s+/g, ' ')
            .trim(),
          120,
        )
        if (excerpt) {
          const author =
            message.quote.from === '我'
              ? dmDisplayName(from)
              : dmDisplayName(message.quote.from)
          event.quote = { id: String(message.quote.id ?? ''), author, excerpt }
          dmReport.quotes += 1
        }
      }
      if (message.ref) dmReport.refsDropped += 1
      converted.push(event)
      dmReport.messagesMigrated += 1
    }

    const merged = [...existingMessages, ...converted].sort(
      (left, right) => (left.ts ?? 0) - (right.ts ?? 0),
    )
    if (merged.length === 0) continue
    if (converted.length > 0) await writeJsonlAtomic(threadFile, merged)

    const first = merged[0]
    const last = merged[merged.length - 1]
    const previousLastAt = existingThread?.lastMessageAt ?? 0
    const record = {
      id: threadId,
      a: group.a,
      b: group.b,
      createdAt: Math.min(existingThread?.createdAt ?? Number.POSITIVE_INFINITY, first.ts ?? migratedAt),
      lastMessageAt: Math.max(previousLastAt, last.ts ?? 0),
    }
    if (!existingThread || (last.ts ?? 0) >= previousLastAt) {
      record.lastBody = dmPreview(last)
      record.lastFrom = last.from
    } else {
      if (existingThread.lastBody) record.lastBody = existingThread.lastBody
      if (existingThread.lastFrom) record.lastFrom = existingThread.lastFrom
    }
    const readAt = { ...(existingThread?.readAt ?? {}) }
    for (const [name, ts] of group.readAt) readAt[name] = Math.max(readAt[name] ?? 0, ts)
    if (Object.keys(readAt).length > 0) record.readAt = readAt

    if (existingThread) Object.assign(existingThread, record)
    else dmThreads.push(record)
    dmReport.migratedThreads += 1

    if (!dmRelations.some((relation) => relation.pair === group.pair)) {
      dmRelations.push({
        pair: group.pair,
        originSpaceId: community.id,
        createdAt: first.ts ?? migratedAt,
      })
    }
    for (const name of group.pinnedUsers) {
      const ids = pinnedAdds.get(name) ?? new Set()
      // chat-prefs keys match the inbox item id, which prefixes the kind.
      ids.add(`dm:${threadId}`)
      pinnedAdds.set(name, ids)
    }
  }

  if (pinnedAdds.size > 0) {
    for (const [username, ids] of pinnedAdds) {
      const current = chatPrefs[username] ?? { pinned: [], muted: [] }
      const pinned = [
        ...new Set([...(Array.isArray(current.pinned) ? current.pinned : []), ...ids]),
      ].slice(0, 200)
      chatPrefs[username] = {
        ...current,
        pinned,
        muted: Array.isArray(current.muted) ? current.muted : [],
      }
    }
    chatPrefsFile.prefs = chatPrefs
    await writeJson(chatPrefsPath, chatPrefsFile)
  }
  await writeJson(dmIndexPath, { threads: dmThreads })
  await writeJson(dmRelationsPath, { relations: dmRelations })
}

// ---------------------------------------------------------------------------
// 8. Dropped HC features (explicit, never pretended to work)
// ---------------------------------------------------------------------------

const droppedFiles = [
  ['favorites.json', '收藏'],
  ['clipboard.json', '剪贴板'],
  ['focus.json', '专注记录'],
  ['letters.json', '匿名信'],
  ['qa-follows.json', '问答关注（HiComu 暂不支持）'],
  ['program-whitelist.json', '小程序设备白名单（HiComu 无此概念）'],
  ['program-external.json', '小程序外链白名单（HiComu 默认禁止跳站外）'],
  ['user-keys.json', '用户自备模型 Key（敏感，不迁）'],
  ['user-key-secret', '用户 Key 加密密钥（敏感，不迁）'],
  ['browser-cookies.json', '浏览器站点登录 Cookie（敏感，不迁）'],
  ['curfew.json', '宵禁 / 上课禁用'],
  ['rate-limit.json', '限流记录'],
  ['play-gate.json', 'HC.Any.play 设备闸'],
  ['site-mode.json', '全局站点模式（HiComu 每个社区自己选主页）'],
]
if (hcQuestions.length > 0) {
  report.dropped.push('问答作者认领（HC 只存 HMAC 标记，迁入后统一挂在归档账号下）')
}
const qaFollowCount = Object.values(hcQaFollows.users ?? {}).reduce(
  (total, entry) => total + (Array.isArray(entry?.ids) ? entry.ids.length : 0),
  0,
)
if (qaFollowCount > 0) {
  report.dropped.push(
    `问答关注（${qaFollowCount} 条；键是 HMAC 匿名编号，没有服务器 SESSION_SECRET 对不回人）`,
  )
}
if (hcUsers.some((user) => user.remarks && Object.keys(user.remarks).length > 0)) {
  report.dropped.push('通讯录备注（HiComu 暂不支持）')
}
if (hcUsers.some((user) => Array.isArray(user.programFavorites) && user.programFavorites.length > 0)) {
  report.dropped.push('小程序收藏（挂在用户记录上的 programFavorites）')
}
if (hcUsers.some((user) => user.playOnly === true)) {
  report.dropped.push('HC.Any.play 专用账号标记')
}

for (const [file, label] of droppedFiles) {
  try {
    await fs.access(path.join(FROM, file))
    report.dropped.push(label)
  } catch {
    // absent — nothing to report
  }
}
if (report.dm && !report.dm.enabled) {
  try {
    await fs.access(path.join(FROM, 'dm.json'))
    report.dropped.push('私聊（本次 --dm-skip）')
  } catch {
    // no dm.json — nothing to skip
  }
}
if (report.dm?.enabled && report.dm.ignoredNonDirect > 0) {
  report.dropped.push(
    `张宝 / 系统公告 / 本地联系人等非真人会话（${report.dm.ignoredNonDirect} 个；只迁真人私聊）`,
  )
}
if (report.dm?.skippedUnmapped > 0) {
  report.warnings.push(
    `私聊：${report.dm.skippedUnmapped} 个会话的参与者不在 users.json（已注销/游客/旧账号），未迁移`,
  )
}

migrationState.users = {
  ...(migrationState.users ?? {}),
  ...Object.fromEntries(
    [...usernameMap.entries()].filter(([, mapped]) => typeof mapped === 'string' && mapped !== ''),
  ),
}
migrationState.communityId = community.id
await writeJson(migrationStatePath, migrationState)

report.finishedAt = new Date().toISOString()
await fs.mkdir(path.dirname(REPORT_PATH), { recursive: true })
await fs.writeFile(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8')

// ---------------------------------------------------------------------------
// 9. Print a human summary
// ---------------------------------------------------------------------------

console.log('')
console.log(DRY_RUN ? 'HC → HiComu 迁移（dry-run，不写任何文件）' : 'HC → HiComu 迁移完成')
console.log(`  社区：${community.name} (/c/${community.slug})  id=${community.id}${report.community.created ? ' [新建]' : ''}`)
console.log(`  成员：${members.length} 人（站主 ${ownerCandidate}，管理员 ${members.filter((member) => member.role === 'admin').length} 人）`)
const usernameChanges = report.users.renamed.filter((item) => item.usernameChanged).length
const displayChanges = report.users.renamed.filter((item) => item.displayNameChanged).length
console.log(
  `  用户：导入 ${report.users.imported} / 来源 ${report.users.source}，HC号变化 ${usernameChanges}，用户名调整 ${displayChanges}，保留旧登录名 ${report.users.aliasCount ?? 0}，跳过 ${report.users.skipped.length}`,
)
const siteOwner = destUsers.find((user) => user.username === report.users.owner)
if (siteOwner) {
  const adminCount = destUsers.filter((user) => user.siteRole === 'admin').length
  console.log(
    `  站点角色：站长 ${siteOwner.displayName}（${siteOwner.username}），管理员 ${adminCount} 人` +
      (report.users.rolesUpgraded ? `；本次修复 ${report.users.rolesUpgraded} 个旧账号的角色` : ''),
  )
}
if (report.siteInvites.source > 0) {
  console.log(
    `  站点邀请码：继承 ${report.siteInvites.imported} 个（可用 ${report.siteInvites.available} 个，已存在 ${report.siteInvites.alreadyPresent} 个）`,
  )
}
console.log(
  `  博客：${report.content.blog} 篇（公开 ${report.content.blogVisibility.public} / 密钥 ${report.content.blogVisibility.secret} / 仅自己 ${report.content.blogVisibility.private + report.content.blogVisibility.custom}）`,
)
if (report.content.blogPasswordLost) {
  console.log(`        其中 ${report.content.blogPasswordLost} 篇私密文章的分享密码无法迁移（只有作者本人能看）`)
}
console.log(
  `  博客互动：评论 ${report.content.comments} 条（其中已隐藏 ${report.content.commentsHidden} 条）/ 点赞 ${report.content.likes} 个 / 关注 ${report.content.follows} 条（无法认领 ${report.content.blogSocialSkipped}）`,
)
console.log(`  问答：${report.content.qaQuestions} 个问题 / ${report.content.qaAnswers} 个回答`)
console.log(
  `  群聊：${report.content.chat} 条（跳过已撤回 ${report.content.chatSkippedRecalled} 条、空消息 ${report.content.chatSkippedEmpty} 条；旧昵称 ${report.content.chatLegacy} 条）`,
)
console.log(`  小程序：${report.programs.imported} 个（跳过 ${report.programs.skipped}），数据 ${report.programs.dataCells} 格，共享 ${report.programs.sharedCells} 格`)
if (report.dm?.enabled) {
  const scopeLabel =
    report.dm.window.mode === 'all'
      ? '全部历史'
      : `${new Date(report.dm.window.cutoff).toISOString().slice(0, 10)} 起（${
          report.dm.window.anchor === 'now'
            ? '按当前时间'
            : report.dm.window.anchor === 'explicit'
              ? '--dm-since'
              : '按导出数据最新消息'
        }，最近 ${report.dm.window.days} 天）`
  console.log(
    `  私聊：${scopeLabel}，真人会话 ${report.dm.migratedThreads} 个 / 消息 ${report.dm.messagesMigrated} 条` +
      (report.dm.window.mode === 'window' ? `（窗口内 ${report.dm.messagesInWindow} 条）` : '') +
      `；跳过：未对上账号 ${report.dm.skippedUnmapped} 个会话` +
      (report.dm.window.mode === 'window' ? `、窗口外 ${report.dm.outsideWindow} 个` : '') +
      (report.dm.mergedConversations > report.dm.migratedThreads
        ? `、合并旧会话 ${report.dm.mergedConversations - report.dm.migratedThreads} 个`
        : ''),
  )
  if (report.dm.mediaCopied > 0 || report.dm.mediaMissing.length > 0) {
    console.log(
      `        图片：复制 ${report.dm.mediaCopied} 张，缺失 ${report.dm.mediaMissing.length} 张（已过期 ${report.dm.mediaExpired} 条）`,
    )
  }
}
console.log(`  图片：复制 ${report.content.imagesCopied} 张，缺失 ${report.content.imagesMissing.length} 张`)
if (report.announcement === 'imported-draft') console.log('  站点公告：HC 旧公告已导入为草稿（设置 → 站点公告 里发布）')
if (report.community.inviteCode) console.log(`  邀请码：${report.community.inviteCode}`)
if (report.users.aliasBlocked.length > 0) {
  console.log('  注意：以下旧登录名和别人重名，没法保留为登录别名，请把新 HC号告知本人：')
  for (const item of report.users.aliasBlocked.slice(0, 20)) {
    console.log(`    ${item.from} → HC号 ${item.username}（用户名 ${item.displayName}）`)
  }
}
const audit = report.users.loginAudit
if (audit) {
  console.log(
    `  登录自检：${audit.checked} 个旧账号，${audit.ownName} 个用旧用户名直达本人` +
      (audit.shadowed.length ? `，${audit.shadowed.length} 个指向同名后创建账号` : '') +
      (audit.unreachable.length ? `，✗ ${audit.unreachable.length} 个无法登录` : ''),
  )
  if (audit.unreachable.length > 0) {
    console.log('  ✗ 以下旧用户名迁移后无法登录（迁移脚本需要修，先别上线）：')
    for (const item of audit.unreachable.slice(0, 20)) {
      console.log(`    ${item.from}（${item.reason}）→ HC号 ${item.username}`)
    }
  }
}
if (report.users.aliasShadows.length > 0) {
  console.log('  注意：以下旧登录名同时被另一个账号用作用户名；按 HC 的旧规则优先归原 HC号所有，')
  console.log('        被遮住的账号如果以前靠这个用户名登录，现在要改用它的 HC号：')
  for (const item of report.users.aliasShadows.slice(0, 20)) {
    console.log(
      `    ${item.from} → HC号 ${item.username}（用户名 ${item.displayName}）；被遮住：${item.shadows}`,
    )
  }
}
if (report.users.renamed.length) {
  console.log('  注意：以下 HC 账号的 HC号/用户名做了调整（原密码仍可用）：')
  for (const item of report.users.renamed.slice(0, 20)) {
    const parts = []
    if (item.usernameChanged) parts.push(`HC号 ${item.username}`)
    if (item.displayNameChanged) parts.push(`用户名 ${item.displayName}`)
    console.log(`    ${item.from} → ${parts.join(' / ')}`)
  }
  if (report.users.renamed.length > 20) console.log(`    ……另有 ${report.users.renamed.length - 20} 条，见报告`)
}
if (report.warnings.length > 0) console.log(`  警告：${report.warnings.length} 条（逐条见报告）`)
if (report.dropped.length) console.log(`  未迁移：${[...new Set(report.dropped)].join('、')}`)
console.log(`  报告：${REPORT_PATH}`)
if (DRY_RUN) console.log('  这是 dry-run；去掉 --dry-run 才会真正写入。')

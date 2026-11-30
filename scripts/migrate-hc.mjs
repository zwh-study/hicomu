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
 *   - DMs, favourites, clipboard, letters, focus/curfew are NOT migrated; the report says so
 *
 * Usage:
 *   node scripts/migrate-hc.mjs --from /path/to/hc/data --data /path/to/hicomu/data \
 *     [--slug hc] [--name "HEZ Center"] [--owner zwh2] [--conflict rename|skip] [--dry-run]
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

if (!FROM) {
  console.error('缺少 --from <HC data 目录>')
  process.exit(2)
}
if (CONFLICT !== 'rename' && CONFLICT !== 'skip') {
  console.error('--conflict 只能是 rename 或 skip')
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
    altOfDropped: [],
  },
  content: {
    blog: 0,
    blogSkipped: 0,
    blogSkippedByVisibility: {},
    blogVisibility: { public: 0, secret: 0, private: 0, custom: 0 },
    blogPasswordLost: 0,
    comments: 0,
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
  announcement: 'none',
  dropped: [],
  warnings: [],
}

// ---------------------------------------------------------------------------
// 1. Identity plan
// ---------------------------------------------------------------------------

const identityKeys = new Set()
for (const user of destUsers) {
  identityKeys.add(String(user.username).toLowerCase())
  identityKeys.add(String(user.displayName ?? '').toLowerCase())
  for (const alias of user.loginAliases ?? []) identityKeys.add(String(alias).toLowerCase())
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

const sortedHcUsers = [...hcUsers].sort(
  (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || String(a.username).localeCompare(String(b.username)),
)

/** old HC username → new HiComu username (or null when skipped) */
const usernameMap = new Map()
const plannedUsers = []

function identityFree(name) {
  return !identityKeys.has(String(name).toLowerCase())
}

for (const hc of sortedHcUsers) {
  const oldName = String(hc.username ?? '')
  if (!oldName) continue

  // Re-runs must recognise the account created by the previous run. Two witnesses:
  // the migration bookkeeping, and the exact password salt/hash (unique to the account).
  const remembered = migrationState.users?.[oldName]
  if (remembered && destUsers.some((user) => user.username === remembered)) {
    usernameMap.set(oldName, remembered)
    report.users.skipped.push({ username: oldName, reason: 'already_migrated', username_after: remembered })
    continue
  }
  if (hc.salt && hc.hash) {
    const sameCredentials = destUsers.find(
      (user) => user.passwordSalt === hc.salt && user.passwordHash === hc.hash,
    )
    if (sameCredentials) {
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
  if (
    oldName.toLowerCase() !== username.toLowerCase() &&
    oldName.toLowerCase() !== displayName.toLowerCase()
  ) {
    if (identityFree(oldName)) {
      loginAliases.push(oldName)
      identityKeys.add(oldName.toLowerCase())
    } else {
      report.users.aliasBlocked.push({ from: oldName, username, displayName })
    }
  }

  identityKeys.add(username.toLowerCase())
  identityKeys.add(displayName.toLowerCase())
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
    // HC's `owner` is the site owner; both owner and admin become site admins.
    siteRole: hc.role === 'owner' || hc.role === 'admin' ? 'admin' : 'user',
    createdAt: typeof hc.createdAt === 'number' ? hc.createdAt : Date.now(),
    lastSeenAt: typeof hc.lastSeenAt === 'number' ? hc.lastSeenAt : (typeof hc.createdAt === 'number' ? hc.createdAt : Date.now()),
    avatarImage: null,
  })

  if (hc.altOf) {
    report.users.altOfDropped.push({ username: oldName, altOf: hc.altOf })
  }
}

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
await writeJson(usersPath, { users: destUsers })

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
    if (existingBlogIds.has(comment.id)) continue
    const author = mapUser(comment.author)
    if (!author) {
      report.content.blogSocialSkipped += 1
      report.warnings.push(`博客评论 ${comment.id} 的作者 ${comment.author} 没有可映射的账号`)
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
        hiddenAt: null,
        parentId: postId,
        format: 'plain',
      },
    })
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
// 8. Dropped HC features (explicit, never pretended to work)
// ---------------------------------------------------------------------------

const droppedFiles = [
  ['dm.json', '私聊'],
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
  ['invite-codes.json', 'HC 站点邀请码（新社区会生成自己的邀请码）'],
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
console.log(
  `  博客：${report.content.blog} 篇（公开 ${report.content.blogVisibility.public} / 密钥 ${report.content.blogVisibility.secret} / 仅自己 ${report.content.blogVisibility.private + report.content.blogVisibility.custom}）`,
)
if (report.content.blogPasswordLost) {
  console.log(`        其中 ${report.content.blogPasswordLost} 篇私密文章的分享密码无法迁移（只有作者本人能看）`)
}
console.log(
  `  博客互动：评论 ${report.content.comments} 条 / 点赞 ${report.content.likes} 个 / 关注 ${report.content.follows} 条（无法认领 ${report.content.blogSocialSkipped}）`,
)
console.log(`  问答：${report.content.qaQuestions} 个问题 / ${report.content.qaAnswers} 个回答`)
console.log(
  `  群聊：${report.content.chat} 条（跳过已撤回 ${report.content.chatSkippedRecalled} 条、空消息 ${report.content.chatSkippedEmpty} 条；旧昵称 ${report.content.chatLegacy} 条）`,
)
console.log(`  小程序：${report.programs.imported} 个（跳过 ${report.programs.skipped}），数据 ${report.programs.dataCells} 格，共享 ${report.programs.sharedCells} 格`)
console.log(`  图片：复制 ${report.content.imagesCopied} 张，缺失 ${report.content.imagesMissing.length} 张`)
if (report.announcement === 'imported-draft') console.log('  站点公告：HC 旧公告已导入为草稿（设置 → 站点公告 里发布）')
if (report.community.inviteCode) console.log(`  邀请码：${report.community.inviteCode}`)
if (report.users.aliasBlocked.length > 0) {
  console.log('  注意：以下旧登录名和别人重名，没法保留为登录别名，请把新 HC号告知本人：')
  for (const item of report.users.aliasBlocked.slice(0, 20)) {
    console.log(`    ${item.from} → HC号 ${item.username}（用户名 ${item.displayName}）`)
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

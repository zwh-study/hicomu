import { randomUUID } from 'node:crypto'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import type {
  Community,
  CommunityManifest,
  CommunityRole,
  CommunityVisibility,
  Membership,
  Theme,
} from './types'
import { officialPlugins } from './plugins/registry'

type CommunitiesFile = { communities: Community[] }
type MembersFile = { members: Membership[] }
type UserCommunitiesFile = { map: Record<string, string[]> }

const RESERVED = new Set([
  'admin', 'api', 'settings', 'login', 'register', 'messages', 'me',
  'communities', 'c', 'join', 'new', 'about',
])
const SLUG_RE = /^[a-z0-9-]{3,32}$/
const COMMUNITY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MEMBER_ROLES = new Set<CommunityRole>(['admin', 'builder', 'member'])

function assertValidCommunityId(id: string): void {
  if (!COMMUNITY_ID_RE.test(id)) throw new Error('invalid_community_id')
}

export const DEFAULT_THEME: Theme = {
  primary: '#3b82f6',
  bg: '#f5f7fb',
  surface: '#ffffff',
  text: '#1f2937',
  radius: 16,
}

export function assertValidSlug(slug: string): void {
  if (!SLUG_RE.test(slug) || RESERVED.has(slug)) throw new Error('invalid_slug')
}

export async function loadCommunities(): Promise<Community[]> {
  return (await readJson<CommunitiesFile>(p.communities(), { communities: [] })).communities
}

export async function saveCommunities(communities: Community[]): Promise<void> {
  await writeJsonAtomic(p.communities(), { communities })
}

export async function getCommunityBySlug(slug: string): Promise<Community | null> {
  return (await loadCommunities()).find((community) => community.slug === slug) ?? null
}

export async function getCommunityById(id: string): Promise<Community | null> {
  return (await loadCommunities()).find((community) => community.id === id) ?? null
}

export async function loadMembers(communityId: string): Promise<Membership[]> {
  assertValidCommunityId(communityId)
  return (await readJson<MembersFile>(p.communityMembers(communityId), { members: [] })).members
}

export async function saveMembers(communityId: string, members: Membership[]): Promise<void> {
  assertValidCommunityId(communityId)
  await writeJsonAtomic(p.communityMembers(communityId), { members })
}

export async function getMembership(communityId: string, username: string): Promise<Membership | null> {
  return (await loadMembers(communityId)).find((member) => member.username === username) ?? null
}

async function loadUserCommunities(): Promise<UserCommunitiesFile> {
  return readJson<UserCommunitiesFile>(p.userCommunities(), { map: {} })
}

export async function listCommunitiesForUser(username: string): Promise<Community[]> {
  const index = await loadUserCommunities()
  const ids = new Set(index.map[username] ?? [])
  return (await loadCommunities()).filter((community) => ids.has(community.id) && !community.hiddenAt)
}

async function addUserCommunity(username: string, communityId: string): Promise<void> {
  await withLock(p.userCommunities(), async () => {
    const index = await loadUserCommunities()
    const ids = index.map[username] ?? []
    if (!ids.includes(communityId)) index.map[username] = [...ids, communityId]
    await writeJsonAtomic(p.userCommunities(), index)
  })
}

async function removeUserCommunity(username: string, communityId: string): Promise<void> {
  await withLock(p.userCommunities(), async () => {
    const index = await loadUserCommunities()
    index.map[username] = (index.map[username] ?? []).filter((id) => id !== communityId)
    await writeJsonAtomic(p.userCommunities(), index)
  })
}

export async function createCommunity(input: {
  owner: string
  name: string
  slug: string
  intro?: string
  visibility?: CommunityVisibility
  templateId?: string
}): Promise<Community> {
  assertValidSlug(input.slug)
  const name = input.name.trim()
  if (name.length < 2 || name.length > 40) throw new Error('invalid_name')
  const id = randomUUID()
  const now = Date.now()
  const community: Community = {
    id,
    slug: input.slug,
    name,
    intro: input.intro?.trim() ?? '',
    cover: null,
    ownerUsername: input.owner,
    visibility: input.visibility ?? 'private',
    templateId: input.templateId ?? 'standard',
    theme: DEFAULT_THEME,
    createdAt: now,
    hiddenAt: null,
  }
  const manifest: CommunityManifest = {
    plugins: ['invite-code', 'chat', 'feed'].map((pluginId) => ({
      id: pluginId,
      version: officialPlugins[pluginId].version,
      enabled: true,
      config: {},
    })),
    layout: ['chat', 'feed'],
    visibility: community.visibility,
    theme: community.theme,
  }
  // Write all side files first; the slug-resolvable community index entry goes last so a
  // partial failure never leaves an ownerless community discoverable by slug.
  await writeJsonAtomic(p.communityManifest(id), manifest)
  await saveMembers(id, [{ communityId: id, username: input.owner, role: 'owner', joinedAt: now }])
  await addUserCommunity(input.owner, id)
  return withLock('communities-index', async () => {
    const communities = await loadCommunities()
    if (communities.some((existing) => existing.slug === input.slug)) throw new Error('slug_taken')
    communities.push(community)
    await saveCommunities(communities)
    return community
  })
}

export async function addMember(communityId: string, username: string, role: CommunityRole = 'member'): Promise<Membership> {
  return withLock(p.communityMembers(communityId), async () => {
    const members = await loadMembers(communityId)
    if (members.some((member) => member.username === username)) throw new Error('already_member')
    const membership: Membership = { communityId, username, role, joinedAt: Date.now() }
    members.push(membership)
    await saveMembers(communityId, members)
    await addUserCommunity(username, communityId)
    return membership
  })
}

export async function leaveCommunity(communityId: string, username: string): Promise<void> {
  await withLock(p.communityMembers(communityId), async () => {
    const members = await loadMembers(communityId)
    const member = members.find((item) => item.username === username)
    if (!member) throw new Error('not_a_member')
    if (member.role === 'owner') throw new Error('owner_must_transfer')
    await saveMembers(communityId, members.filter((item) => item.username !== username))
  })
  await removeUserCommunity(username, communityId)
}

export async function transferOwnership(communityId: string, from: string, to: string): Promise<void> {
  await withLock(p.communityMembers(communityId), async () => {
    const members = await loadMembers(communityId)
    const owner = members.find((item) => item.username === from)
    const next = members.find((item) => item.username === to)
    if (!owner || owner.role !== 'owner') throw new Error('not_owner')
    if (!next) throw new Error('target_not_member')
    // Write the community pointer first (crash leaves it ahead, not behind), then roles.
    // `'communities-index'` is a distinct key from `p.communityMembers(...)` — no same-key nesting.
    await withLock('communities-index', async () => {
      const communities = await loadCommunities()
      const community = communities.find((item) => item.id === communityId)
      if (!community) throw new Error('unknown_community')
      community.ownerUsername = to
      await saveCommunities(communities)
    })
    owner.role = 'admin'
    next.role = 'owner'
    await saveMembers(communityId, members)
  })
}

export async function setMemberRole(communityId: string, username: string, role: Exclude<CommunityRole, 'owner'>): Promise<void> {
  if (!MEMBER_ROLES.has(role as CommunityRole)) throw new Error('cannot_change_owner')
  await withLock(p.communityMembers(communityId), async () => {
    const members = await loadMembers(communityId)
    const member = members.find((item) => item.username === username)
    if (!member) throw new Error('not_a_member')
    if (member.role === 'owner') throw new Error('cannot_change_owner')
    member.role = role
    await saveMembers(communityId, members)
  })
}

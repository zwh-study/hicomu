import { loadMembers, loadSpaces } from './communities'
import { loadUsers } from './users'
import type { SpaceVisibility } from './types'

const DAY_MS = 24 * 60 * 60 * 1000

export interface CommunityStatRow {
  id: string
  slug: string
  name: string
  visibility: SpaceVisibility
  memberCount: number
  active7dCount: number
  createdAt: number
}

export interface SiteStats {
  totalUsers: number
  dauToday: number
  dau24h: number
  wau7d: number
  mau30d: number
  newUsersToday: number
  newUsers7d: number
  totalCommunities: number
  publicCommunities: number
  unlistedCommunities: number
  privateCommunities: number
  totalHomes: number
  totalMemberships: number
  communities: CommunityStatRow[]
}

/**
 * Aggregate site-wide user, community, and activity metrics for the Site Admin dashboard.
 * Uses each user's `lastSeenAt` (updated hourly on authenticated activity) and current
 * community memberships, excluding hidden spaces.
 */
export async function computeSiteStats(now = Date.now()): Promise<SiteStats> {
  const [users, spaces] = await Promise.all([loadUsers(), loadSpaces()])

  const nowDate = new Date(now)
  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  ).getTime()
  const ago24h = now - DAY_MS
  const ago7d = now - 7 * DAY_MS
  const ago30d = now - 30 * DAY_MS

  const userLastSeen = new Map<string, number>()
  let dauToday = 0
  let dau24h = 0
  let wau7d = 0
  let mau30d = 0
  let newUsersToday = 0
  let newUsers7d = 0

  for (const user of users) {
    userLastSeen.set(user.username, user.lastSeenAt)
    if (user.lastSeenAt >= startOfToday) dauToday += 1
    if (user.lastSeenAt >= ago24h) dau24h += 1
    if (user.lastSeenAt >= ago7d) wau7d += 1
    if (user.lastSeenAt >= ago30d) mau30d += 1
    if (user.createdAt >= startOfToday) newUsersToday += 1
    if (user.createdAt >= ago7d) newUsers7d += 1
  }

  const visibleCommunities = spaces.filter(
    (space) => space.kind === 'community' && !space.hiddenAt,
  )
  const totalHomes = spaces.filter((space) => space.kind === 'home' && !space.hiddenAt).length

  let publicCommunities = 0
  let unlistedCommunities = 0
  let privateCommunities = 0
  for (const c of visibleCommunities) {
    if (c.visibility === 'public') publicCommunities += 1
    else if (c.visibility === 'unlisted') unlistedCommunities += 1
    else privateCommunities += 1
  }

  const memberLists = await Promise.all(
    visibleCommunities.map(async (community) => ({
      community,
      members: await loadMembers(community.id),
    })),
  )

  let totalMemberships = 0
  const communities: CommunityStatRow[] = memberLists
    .map(({ community, members }) => {
      totalMemberships += members.length
      let active7dCount = 0
      for (const member of members) {
        const seen = userLastSeen.get(member.username) ?? 0
        if (seen >= ago7d) active7dCount += 1
      }
      return {
        id: community.id,
        slug: community.slug,
        name: community.name,
        visibility: community.visibility,
        memberCount: members.length,
        active7dCount,
        createdAt: community.createdAt,
      }
    })
    .sort((a, b) => b.memberCount - a.memberCount || b.active7dCount - a.active7dCount)

  return {
    totalUsers: users.length,
    dauToday,
    dau24h,
    wau7d,
    mau30d,
    newUsersToday,
    newUsers7d,
    totalCommunities: visibleCommunities.length,
    publicCommunities,
    unlistedCommunities,
    privateCommunities,
    totalMemberships,
    totalHomes,
    communities,
  }
}

import type { Community, ContentVisibility, Membership, PluginManifest, User } from './types'

export type CommunityAccess = 'member' | 'public' | 'join-page' | 'none'

export function communityAccess(
  _user: User | null,
  community: Community,
  membership: Membership | null,
): CommunityAccess {
  if (membership) return 'member'
  if (community.visibility === 'public') return 'public'
  if (community.visibility === 'unlisted') return 'join-page'
  return 'none'
}

export function contentCeiling(community: Community): ContentVisibility {
  return community.visibility === 'public' ? 'public' : 'members'
}

export function clampContentVisibility(
  community: Community,
  manifest: PluginManifest,
  requested: ContentVisibility,
): ContentVisibility {
  const order: ContentVisibility[] = ['members', 'public']
  const ceiling = order[Math.min(order.indexOf(manifest.visibility.max), order.indexOf(contentCeiling(community)))]
  return order.indexOf(requested) <= order.indexOf(ceiling) ? requested : ceiling
}

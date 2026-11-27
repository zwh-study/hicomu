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

export type NonMemberAccess = 'public' | 'join-page' | 'join' | 'none'

/**
 * What a non-member may do on `/c/<slug>`. For a private community the invite
 * link itself is the capability: a `?invite=` param carrying a non-empty code
 * unlocks the join card, while a bare slug stays `none` (404) so private
 * communities never leak their existence.
 */
export function joinAccessFor(
  community: Pick<Community, 'visibility'>,
  rawInvite: string | string[] | undefined,
): NonMemberAccess {
  if (community.visibility === 'public') return 'public'
  if (community.visibility === 'unlisted') return 'join-page'
  const invite = Array.isArray(rawInvite) ? rawInvite[0] : rawInvite
  return typeof invite === 'string' && invite.trim().length > 0 ? 'join' : 'none'
}

export function contentCeiling(community: Community): ContentVisibility {
  return community.visibility === 'public' ? 'public' : 'members'
}

export function clampContentVisibility(
  community: Community,
  manifest: PluginManifest,
  requested: ContentVisibility,
): ContentVisibility {
  // Fail closed: anything unrecognised is treated as the most restrictive value.
  const wanted: ContentVisibility = requested === 'public' ? 'public' : 'members'
  const pluginMax: ContentVisibility = manifest.visibility.max === 'public' ? 'public' : 'members'
  const order: ContentVisibility[] = ['members', 'public']
  const ceiling = order[Math.min(order.indexOf(pluginMax), order.indexOf(contentCeiling(community)))]
  return order.indexOf(wanted) <= order.indexOf(ceiling) ? wanted : ceiling
}

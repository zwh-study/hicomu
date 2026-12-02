import { getMembership } from './communities'
import { areFriends } from './dm'
import type { Space, ContentVisibility, Membership, PluginManifest, User } from './types'

export type CommunityAccess = 'member' | 'public' | 'join-page' | 'none'

export function communityAccess(
  _user: User | null,
  community: Space,
  membership: Membership | null,
): CommunityAccess {
  if (membership) return 'member'
  if (community.visibility === 'public') return 'public'
  if (community.visibility === 'unlisted') return 'join-page'
  return 'none'
}

export type HomeAccess = 'owner' | 'friend' | 'public' | 'none'

/**
 * Who may view a home. `friends` reuses the DM relation table — the same two-way
 * relation the contacts page calls friends — rather than creating a second friend list.
 */
export async function homeAccess(home: Space, viewer: User | null): Promise<HomeAccess> {
  if (viewer && viewer.username === home.ownerUsername) return 'owner'
  if (home.visibility === 'public') return 'public'
  if (home.visibility === 'friends' && viewer) {
    if (await areFriends(home.ownerUsername, viewer.username)) return 'friend'
  }
  return 'none'
}

/**
 * The single entry point for "may this viewer see this space?".
 *
 * Communities keep their membership-based answer (member / public / join-page / none);
 * homes use owner / friend / public / none. Call sites decide what to render, but the
 * access values themselves only come from here and `communityAccess`.
 */
export async function spaceAccess(
  space: Space,
  viewer: User | null,
): Promise<HomeAccess | CommunityAccess> {
  if (space.kind === 'home') return homeAccess(space, viewer)
  if (space.kind === 'explore') return space.visibility === 'public' ? 'public' : 'none'
  const membership = viewer ? await getMembership(space.id, viewer.username) : null
  return communityAccess(viewer, space, membership)
}

export type NonMemberAccess = 'public' | 'join-page' | 'join' | 'none'

/**
 * What a non-member may do on `/c/<slug>`. For a private community the invite
 * link itself is the capability: a `?invite=` param carrying a non-empty code
 * unlocks the join card, while a bare slug stays `none` (404) so private
 * communities never leak their existence.
 */
export function joinAccessFor(
  community: Pick<Space, 'visibility'>,
  rawInvite: string | string[] | undefined,
): NonMemberAccess {
  if (community.visibility === 'public') return 'public'
  if (community.visibility === 'unlisted') return 'join-page'
  const invite = Array.isArray(rawInvite) ? rawInvite[0] : rawInvite
  return typeof invite === 'string' && invite.trim().length > 0 ? 'join' : 'none'
}

/** Author-only rows are invisible to everyone except their author (moderators included). */
export function canViewContent(
  item: { authorUsername: string; visibility: ContentVisibility },
  viewer: { username: string },
): boolean {
  return item.visibility !== 'author' || item.authorUsername === viewer.username
}

export function contentCeiling(community: Space): ContentVisibility {
  if (community.kind === 'explore') return 'public'
  return community.visibility === 'public' ? 'public' : 'members'
}

export function clampContentVisibility(
  community: Space,
  manifest: PluginManifest,
  requested: ContentVisibility,
): ContentVisibility {
  // Author-only is stricter than any plugin/community ceiling, so it never needs clamping.
  if (requested === 'author') return 'author'
  // Fail closed: anything unrecognised is treated as the most restrictive shared value.
  const wanted: ContentVisibility = requested === 'public' ? 'public' : 'members'
  const pluginMax: ContentVisibility = manifest.visibility.max === 'public' ? 'public' : 'members'
  const order: ContentVisibility[] = ['members', 'public']
  const ceiling = order[Math.min(order.indexOf(pluginMax), order.indexOf(contentCeiling(community)))]
  return order.indexOf(wanted) <= order.indexOf(ceiling) ? wanted : ceiling
}

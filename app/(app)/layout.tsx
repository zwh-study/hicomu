import { cookies } from 'next/headers'
import { optionalUser } from '@/lib/session'
import { listCommunitiesForUser, getMembership, getExploreSpace } from '@/lib/communities'
import { getPrefs } from '@/lib/prefs'
import { getEnabledPlugins } from '@/lib/plugins/host'
import { publicUser } from '@/lib/users'
import { listThreads } from '@/lib/dm'
import { Shell } from '@/components/Shell'
import type { CommunityRole, Prefs } from '@/lib/types'

const GUEST_PREFS: Prefs = {
  theme: 'system',
  density: 'comfortable',
  explore: true,
  perSpace: {},
}

/**
 * Server shell for the main screens. It no longer requires a session: guests can walk
 * the shell (社区 feed / 消息 / 我的), while each page decides what a guest may see.
 * The selected-community cookie is passed down so DMs can wear that community's colours
 * even though the DM URL itself is personal.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await optionalUser()
  const communities = user ? await listCommunitiesForUser(user.username) : []
  const prefs = user ? await getPrefs(user.username) : GUEST_PREFS

  const roles: Record<string, CommunityRole> = {}
  /** Which plugin nav routes the switcher may preserve when changing community. */
  const routes: Record<string, string[]> = {}
  if (user) {
    for (const community of communities) {
      const membership = await getMembership(community.id, user.username)
      if (membership) roles[community.id] = membership.role
      try {
        const plugins = await getEnabledPlugins(community.id)
        routes[community.id] = [
          ...new Set(
            plugins.flatMap((plugin) =>
              plugin.surfaces.flatMap((surface) => (surface.type === 'nav' ? [surface.route] : [])),
            ),
          ),
        ]
      } catch {
        // A broken manifest must not take the whole shell down.
        routes[community.id] = []
      }
    }
  }

  // The explore page is its own Space with its own colours; the shell cannot read the
  // pathname, so it receives the theme here and switches on `/explore` client-side.
  const exploreSpace = await getExploreSpace()
  const selectedSpaceId = (await cookies()).get('hicomu_current_community')?.value ?? null
  const unreadDms = user
    ? (await listThreads(user.username)).filter(
        (thread) =>
          Boolean(thread.lastFrom) &&
          thread.lastMessageAt > (thread.readAt?.[user.username] ?? 0) &&
          thread.lastFrom !== user.username,
      ).length
    : 0

  return (
    <Shell
      user={user ? publicUser(user) : null}
      communities={communities}
      roles={roles}
      routes={routes}
      prefs={prefs}
      selectedSpaceId={selectedSpaceId}
      exploreSpace={exploreSpace}
      unreadDms={unreadDms}
    >
      {children}
    </Shell>
  )
}

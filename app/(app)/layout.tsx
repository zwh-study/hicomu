import { requireUser } from '@/lib/session'
import { listCommunitiesForUser, getMembership } from '@/lib/communities'
import { getPrefs } from '@/lib/prefs'
import { publicUser } from '@/lib/users'
import { Shell } from '@/components/Shell'
import type { CommunityRole } from '@/lib/types'

/**
 * Server shell for every signed-in screen. Data is fetched here and handed to the
 * client `Shell`, which matches the URL against the community list to pick the theme
 * (a server layout cannot read `usePathname`).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser()
  const communities = await listCommunitiesForUser(user.username)
  const prefs = await getPrefs(user.username)

  const roles: Record<string, CommunityRole> = {}
  for (const community of communities) {
    const membership = await getMembership(community.id, user.username)
    if (membership) roles[community.id] = membership.role
  }

  return (
    <Shell user={publicUser(user)} communities={communities} roles={roles} prefs={prefs}>
      {children}
    </Shell>
  )
}

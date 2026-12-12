import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { ensureHomeForUser, getSpaceById } from '@/lib/communities'

/**
 * Redirect `/studio` directly to the real WYSIWYG space canvas (`/h/<slug>/settings/layout`
 * or `/c/<slug>/settings/layout`), where the bottom AI command bar and Ordinary/Expert modes
 * live directly on top of the real page.
 */
export default async function StudioRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ spaceId?: string }>
}) {
  const user = await requireUser()
  const { spaceId } = await searchParams
  if (spaceId) {
    const space = await getSpaceById(spaceId)
    if (space && !space.hiddenAt) {
      if (space.kind === 'home' && space.ownerUsername === user.username) {
        redirect(`/h/${space.slug}/settings/layout`)
      }
      if (space.kind === 'community') {
        redirect(`/c/${space.slug}/settings/layout`)
      }
    }
  }
  const home = await ensureHomeForUser(user.username, user.displayName)
  redirect(`/h/${home.slug}/settings/layout`)
}

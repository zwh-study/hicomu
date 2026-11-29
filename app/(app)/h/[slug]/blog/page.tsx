import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getHomeBySlug } from '@/lib/communities'
import { homeAccess } from '@/lib/visibility'
import { SpaceBlogIndex, homeBlogContext } from '@/components/SpaceBlog'

/** The home's personal blog. Friends and public readers may read it, never write it. */
export default async function HomeBlogPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const home = await getHomeBySlug(slug)
  if (!home || home.hiddenAt) notFound()

  const access = await homeAccess(home, user)
  if (access === 'none') notFound()

  return <SpaceBlogIndex ctx={homeBlogContext(home, user)} />
}

import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getHomeBySlug } from '@/lib/communities'
import { homeAccess } from '@/lib/visibility'
import { SpaceBlogNew, homeBlogContext } from '@/components/SpaceBlog'

export default async function NewHomeBlogPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const user = await requireUser()
  const { slug } = await params
  const { from: rawFrom } = await searchParams
  const fromHome = (Array.isArray(rawFrom) ? rawFrom[0] : rawFrom) === 'home'
  const home = await getHomeBySlug(slug)
  if (!home || home.hiddenAt) notFound()

  // Only the owner writes at home; a friend or public reader gets the same 404 as a
  // non-existent page so the route does not advertise itself.
  if ((await homeAccess(home, user)) !== 'owner') notFound()

  return <SpaceBlogNew ctx={homeBlogContext(home, user)} fromHome={fromHome} />
}

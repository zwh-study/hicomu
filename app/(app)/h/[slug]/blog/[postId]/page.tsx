import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getHomeBySlug } from '@/lib/communities'
import { homeAccess } from '@/lib/visibility'
import { SpaceBlogPost, homeBlogContext } from '@/components/SpaceBlog'

export default async function HomeBlogPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; postId: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const user = await requireUser()
  const { slug, postId } = await params
  const { from: rawFrom } = await searchParams
  const fromHome = (Array.isArray(rawFrom) ? rawFrom[0] : rawFrom) === 'home'
  const home = await getHomeBySlug(slug)
  if (!home || home.hiddenAt) notFound()

  const access = await homeAccess(home, user)
  if (access === 'none') notFound()

  return (
    <SpaceBlogPost
      ctx={homeBlogContext(home, user)}
      postId={postId}
      fromHome={fromHome}
    />
  )
}

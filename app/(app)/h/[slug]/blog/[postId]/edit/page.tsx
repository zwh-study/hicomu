import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getHomeBySlug } from '@/lib/communities'
import { homeAccess } from '@/lib/visibility'
import { SpaceBlogEdit, homeBlogContext } from '@/components/SpaceBlog'

export default async function EditHomeBlogPostPage({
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

  if ((await homeAccess(home, user)) !== 'owner') notFound()

  return (
    <SpaceBlogEdit
      ctx={homeBlogContext(home, user)}
      postId={postId}
      fromHome={fromHome}
    />
  )
}

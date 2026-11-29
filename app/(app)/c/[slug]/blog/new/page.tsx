import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { SpaceBlogNew, communityBlogContext } from '@/components/SpaceBlog'

export default async function NewBlogPostPage({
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
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()

  return (
    <SpaceBlogNew
      ctx={communityBlogContext(community, user, membership)}
      fromHome={fromHome}
    />
  )
}

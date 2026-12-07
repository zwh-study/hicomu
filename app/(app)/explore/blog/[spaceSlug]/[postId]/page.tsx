import { notFound } from 'next/navigation'
import { optionalUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { SpaceBlogPost, communityBlogContext } from '@/components/SpaceBlog'

export default async function ExploreBlogPostPage({
  params,
}: {
  params: Promise<{ spaceSlug: string; postId: string }>
}) {
  const user = await optionalUser()
  const { spaceSlug, postId } = await params
  const community = await getCommunityBySlug(spaceSlug)
  if (!community || community.hiddenAt || community.visibility !== 'public') notFound()

  const membership = user ? await getMembership(community.id, user.username) : null

  return (
    <SpaceBlogPost
      ctx={communityBlogContext(community, user, membership)}
      postId={postId}
      fromHome={false}
      backFallback="/explore/blog"
      backLabel="公开博客"
      sourceCommunityHref={`/c/${community.slug}/blog/${postId}`}
    />
  )
}

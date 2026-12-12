import { notFound } from 'next/navigation'
import { optionalUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { SpaceBlogPost, communityBlogContext } from '@/components/SpaceBlog'

export default async function BlogPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; postId: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  // Public blogs are linked from `/explore`; guests and non-members may read a public
  // post in a public community. SpaceBlogPost is the single access gate for every case.
  const user = await optionalUser()
  const { slug, postId } = await params
  const { from: rawFrom } = await searchParams
  const fromHome = (Array.isArray(rawFrom) ? rawFrom[0] : rawFrom) === 'home'
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = user ? await getMembership(community.id, user.username) : null

  return (
    <SpaceBlogPost
      ctx={communityBlogContext(community, user, membership)}
      postId={postId}
      fromHome={fromHome}
    />
  )
}

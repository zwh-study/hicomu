import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { SpaceBlogIndex, communityBlogContext } from '@/components/SpaceBlog'

/** Community blog index. The shared view owns the data and the HC-style layout. */
export default async function BlogPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()

  return <SpaceBlogIndex ctx={communityBlogContext(community, user, membership)} />
}

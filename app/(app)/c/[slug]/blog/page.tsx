import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { SpaceBlogIndex, communityBlogContext } from '@/components/SpaceBlog'

/** Community blog index. The shared view owns the data and the HC-style layout. */
export default async function BlogPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{
    mine?: string | string[]
    before?: string | string[]
    limit?: string | string[]
    q?: string | string[]
    board?: string | string[]
    topic?: string | string[]
    followed?: string | string[]
  }>
}) {
  const user = await requireUser()
  const { slug } = await params
  const { mine, before, limit, q, board, topic, followed } = await searchParams
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? ''
  const parsedBefore = Number(Array.isArray(before) ? before[0] : before)
  const beforeTs = Number.isFinite(parsedBefore) && parsedBefore > 0 ? parsedBefore : undefined
  const parsedLimit = Number(Array.isArray(limit) ? limit[0] : limit)
  const pageLimit =
    Number.isFinite(parsedLimit) && parsedLimit > 30 ? Math.min(Math.floor(parsedLimit), 300) : undefined
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()

  return (
    <SpaceBlogIndex
      ctx={communityBlogContext(community, user, membership)}
      scope={(Array.isArray(mine) ? mine[0] : mine) === '1' ? 'mine' : 'all'}
      before={beforeTs}
      limit={pageLimit}
      query={one(q)}
      board={one(board) || undefined}
      topic={one(topic) || undefined}
      followedOnly={one(followed) === '1'}
    />
  )
}

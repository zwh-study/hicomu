import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getHomeBySlug } from '@/lib/communities'
import { homeAccess } from '@/lib/visibility'
import { SpaceBlogIndex, homeBlogContext } from '@/components/SpaceBlog'

/** The home's personal blog. Friends and public readers may read it, never write it. */
export default async function HomeBlogPage({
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
  }>
}) {
  const user = await requireUser()
  const { slug } = await params
  const { mine, before, limit, q, board, topic } = await searchParams
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? ''
  const parsedBefore = Number(Array.isArray(before) ? before[0] : before)
  const beforeTs = Number.isFinite(parsedBefore) && parsedBefore > 0 ? parsedBefore : undefined
  const parsedLimit = Number(Array.isArray(limit) ? limit[0] : limit)
  const pageLimit =
    Number.isFinite(parsedLimit) && parsedLimit > 30 ? Math.min(Math.floor(parsedLimit), 300) : undefined
  const home = await getHomeBySlug(slug)
  if (!home || home.hiddenAt) notFound()

  const access = await homeAccess(home, user)
  if (access === 'none') notFound()

  return (
    <SpaceBlogIndex
      ctx={homeBlogContext(home, user)}
      scope={(Array.isArray(mine) ? mine[0] : mine) === '1' ? 'mine' : 'all'}
      before={beforeTs}
      limit={pageLimit}
      query={one(q)}
      board={one(board) || undefined}
      topic={one(topic) || undefined}
    />
  )
}

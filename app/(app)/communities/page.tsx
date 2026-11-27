import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { listCommunitiesForUser } from '@/lib/communities'

const CURRENT_COMMUNITY_COOKIE = 'hicomu_current_community'

/**
 * Landing pad for the 社区 tab. The remembered community is only honoured when the user
 * still belongs to it — a stale cookie (left or deleted community) falls through to the
 * first community instead of redirecting into a wall.
 */
export default async function CommunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ create?: string | string[] }>
}) {
  const { create: rawCreate } = await searchParams
  const create = Array.isArray(rawCreate) ? rawCreate[0] : rawCreate
  if (create === '1') redirect('/communities/new')

  const user = await requireUser()
  const communities = await listCommunitiesForUser(user.username)

  const store = await cookies()
  const rememberedId = store.get(CURRENT_COMMUNITY_COOKIE)?.value ?? ''
  const remembered = rememberedId
    ? communities.find((community) => community.id === rememberedId)
    : null
  if (remembered) redirect(`/c/${remembered.slug}`)
  if (communities.length > 0) redirect(`/c/${communities[0].slug}`)

  return (
    <section className="hc-empty">
      <h1>还没有社区</h1>
      <p>创建一个属于自己的地方，或用邀请码加入别人的社区。</p>
      <Link className="hc-button" href="/communities/new">
        创建或加入社区
      </Link>
    </section>
  )
}

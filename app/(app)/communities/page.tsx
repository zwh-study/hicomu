import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { listCommunitiesForUser } from '@/lib/communities'

const CURRENT_COMMUNITY_COOKIE = 'hicomu_current_community'

/**
 * Landing pad for the 社区 tab. Guests see the empty shell (no personal content); the
 * public feed lives in its own 探索 tab. For signed-in users the remembered community is
 * honoured only when they still belong to it.
 */
export default async function CommunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ create?: string | string[] }>
}) {
  const { create: rawCreate } = await searchParams
  const create = Array.isArray(rawCreate) ? rawCreate[0] : rawCreate
  if (create === '1') redirect('/communities/new')

  const user = await optionalUser()
  if (!user) {
    return (
      <section className="hc-empty">
        <h1>还没有社区</h1>
        <p>
          登录或注册后可以创建、加入社区；公开内容可以在「探索」里先逛。
        </p>
        <p className="hc-auth-actions">
          <Link className="hc-button" href="/login">
            登录
          </Link>
          <Link className="hc-text-button" href="/register">
            用邀请码注册
          </Link>
        </p>
        <p className="hc-hint">
          <Link className="hc-link" href="/explore">
            先逛逛公开内容
          </Link>
        </p>
      </section>
    )
  }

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

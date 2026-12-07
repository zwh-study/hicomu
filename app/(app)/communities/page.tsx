import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { listCommunitiesForUser } from '@/lib/communities'
import { listDiscoverableCommunities } from '@/lib/community-discovery'
import { CommunityShowcase } from '@/components/CommunityShowcase'

const CURRENT_COMMUNITY_COOKIE = 'hicomu_current_community'

/**
 * Landing pad for the 社区 tab. Guests and users with no joined communities see
 * discoverable public communities so newcomers can immediately explore and join.
 * Signed-in members jump straight to their remembered or first community.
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
    const discoverable = await listDiscoverableCommunities(12)
    return (
      <section>
        <div className="hc-empty" style={{ marginBottom: 20 }}>
          <h1>欢迎来到 HiComu</h1>
          <p>
            可自由装扮的社区与个人空间：无需邀请码即可在「探索」浏览全站公开内容；登录后可加入或创建自己的社区。
          </p>
          <p className="hc-auth-actions">
            <Link className="hc-button" href="/explore">
              先逛探索页 →
            </Link>
            <Link className="hc-text-button" href="/login">
              登录
            </Link>
            <Link className="hc-text-button" href="/register">
              用邀请码注册
            </Link>
          </p>
        </div>
        <div className="hc-portal-section">
          <header className="hc-portal-section-head">
            <h2>公开社区推荐</h2>
            <Link className="hc-text-button" href="/explore/communities">
              查看全部 →
            </Link>
          </header>
          <CommunityShowcase communities={discoverable} />
        </div>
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

  const discoverable = await listDiscoverableCommunities(12)
  return (
    <section>
      <div className="hc-empty" style={{ marginBottom: 20 }}>
        <h1>还没有加入社区</h1>
        <p>你可以创建自己的社区、输入邀请码加入，或先去「探索」逛逛全站公开内容。</p>
        <p className="hc-auth-actions">
          <Link className="hc-button" href="/communities/new">
            创建或加入社区
          </Link>
          <Link className="hc-text-button" href="/explore">
            逛探索页 →
          </Link>
        </p>
      </div>
      <div className="hc-portal-section">
        <header className="hc-portal-section-head">
          <h2>公开社区推荐</h2>
          <Link className="hc-text-button" href="/explore/communities">
            查看全部 →
          </Link>
        </header>
        <CommunityShowcase communities={discoverable} />
      </div>
    </section>
  )
}

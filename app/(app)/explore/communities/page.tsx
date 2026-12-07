import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { listDiscoverableCommunities } from '@/lib/community-discovery'
import { BackLink } from '@/components/BackLink'
import { CommunityShowcase } from '@/components/CommunityShowcase'

export default async function ExploreCommunitiesPage() {
  const user = await optionalUser()
  const prefs = user ? await getPrefs(user.username) : null
  if (prefs && !prefs.explore) {
    return (
      <section>
        <div className="hc-page-head">
          <BackLink fallback="/explore" label="探索" />
          <h1 className="hc-page-title">公开社区</h1>
        </div>
        <p className="hc-hint">
          探索已关闭，可在 <Link className="hc-link" href="/me/settings">我的 → 设置</Link> 重新打开。
        </p>
      </section>
    )
  }

  const communities = await listDiscoverableCommunities(100)

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/explore" label="探索" />
        <h1 className="hc-page-title">公开社区</h1>
      </div>
      <p className="hc-hint" style={{ marginBottom: 12 }}>
        开启推荐曝光的公开社区，点进即可体验装扮与公开内容。
      </p>
      <CommunityShowcase communities={communities} />
    </section>
  )
}

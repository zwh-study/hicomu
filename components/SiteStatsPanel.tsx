import Link from 'next/link'
import type { SiteStats } from '@/lib/site-stats'
import type { SpaceVisibility } from '@/lib/types'

function shortDate(ts: number): string {
  const date = new Date(ts)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

function visibilityLabel(v: SpaceVisibility): string {
  if (v === 'public') return '公开'
  if (v === 'unlisted') return '非公开'
  if (v === 'friends') return '朋友可见'
  if (v === 'self') return '仅自己'
  return '私密'
}

export function SiteStatsPanel({ stats }: { stats: SiteStats }) {
  return (
    <section className="hc-card hc-site-stats-card">
      <h2 className="hc-section-title">站点数据概览</h2>
      <div className="hc-stats-grid">
        <div className="hc-stat-box">
          <span className="hc-stat-label">总用户数</span>
          <strong className="hc-stat-value">{stats.totalUsers}</strong>
          <span className="hc-stat-sub">
            今日 +{stats.newUsersToday} · 7日 +{stats.newUsers7d}
          </span>
        </div>
        <div className="hc-stat-box">
          <span className="hc-stat-label">日活跃用户 (DAU)</span>
          <strong className="hc-stat-value">{stats.dauToday}</strong>
          <span className="hc-stat-sub">
            近24h {stats.dau24h} · 7日 {stats.wau7d} · 30日 {stats.mau30d}
          </span>
        </div>
        <div className="hc-stat-box">
          <span className="hc-stat-label">社区数量</span>
          <strong className="hc-stat-value">{stats.totalCommunities}</strong>
          <span className="hc-stat-sub">
            公开 {stats.publicCommunities} · 非公开 {stats.unlistedCommunities} · 私密 {stats.privateCommunities}
          </span>
        </div>
        <div className="hc-stat-box">
          <span className="hc-stat-label">社区成员总人次</span>
          <strong className="hc-stat-value">{stats.totalMemberships}</strong>
          <span className="hc-stat-sub">个人空间（家）{stats.totalHomes}</span>
        </div>
      </div>

      <h3 className="hc-stat-subhead">社区人数与活跃分布</h3>
      {stats.communities.length === 0 ? (
        <p className="hc-hint">暂无社区。</p>
      ) : (
        <ul className="hc-plain-list hc-settings-scroll">
          {stats.communities.map((community) => (
            <li key={community.id} className="hc-member-row">
              <span className="hc-member-identity">
                <Link className="hc-member-name hc-link" href={`/c/${community.slug}`}>
                  {community.name}
                </Link>
                <span className="hc-hint">
                  /c/{community.slug} · 创建于 {shortDate(community.createdAt)}
                </span>
              </span>
              <span
                className={
                  community.visibility === 'public'
                    ? 'hc-vis-chip hc-vis-public'
                    : 'hc-vis-chip hc-hidden-chip'
                }
              >
                {visibilityLabel(community.visibility)}
              </span>
              <span className="hc-member-role">
                {community.memberCount} 人 · 7日活跃 {community.active7dCount}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

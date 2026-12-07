import Link from 'next/link'
import type { DiscoverableCommunity } from '@/lib/community-discovery'
import { Avatar } from './Avatar'

function contentSummary(c: DiscoverableCommunity): string {
  const parts: string[] = [`${c.memberCount} 位成员`]
  if (c.publicBlogCount > 0) parts.push(`${c.publicBlogCount} 篇博客`)
  if (c.publicQaCount > 0) parts.push(`${c.publicQaCount} 个问答`)
  if (c.publicProgramCount > 0) parts.push(`${c.publicProgramCount} 个小程序`)
  return parts.join(' · ')
}

export function CommunityShowcase({
  communities,
  emptyText = '暂时还没有开启推荐曝光的公开社区。',
}: {
  communities: DiscoverableCommunity[]
  emptyText?: string
}) {
  if (communities.length === 0) {
    return <p className="hc-empty-line">{emptyText}</p>
  }

  return (
    <div className="hc-community-showcase">
      {communities.map((community) => (
        <Link
          key={community.id}
          href={`/c/${community.slug}`}
          className="hc-card hc-community-showcase-card"
        >
          <div className="hc-community-showcase-head">
            <Avatar
              name={community.name}
              color={community.avatarColor}
              image={community.avatarImage}
              size={42}
            />
            <div className="hc-community-showcase-title-wrap">
              <div className="hc-community-showcase-title-row">
                <strong className="hc-community-showcase-name">{community.name}</strong>
                {community.featured ? (
                  <span className="hc-vis-chip hc-vis-public">推荐</span>
                ) : null}
              </div>
              <span className="hc-hint" style={{ fontSize: 12 }}>
                {contentSummary(community)}
              </span>
            </div>
          </div>
          {community.intro ? (
            <p className="hc-community-showcase-intro">{community.intro}</p>
          ) : null}
        </Link>
      ))}
    </div>
  )
}

import Link from 'next/link'
import type { Space } from '@/lib/types'
import type { PortalStreamItem } from '@/lib/portal'
import { Avatar } from './Avatar'

function authorLabel(item: PortalStreamItem): string {
  if (item.anonymous) return item.mine ? '我（匿名）' : '匿名'
  return item.authorName ?? '匿名'
}

function coverStyle(community: Space): React.CSSProperties {
  return {
    background: `linear-gradient(135deg, ${community.theme.primary}, ${community.theme.primary}88)`,
  }
}

/** HC-style content card used by the community home streams and the blog feed grid. */
export function PortalCard({
  item,
  community,
  compact = false,
  badge,
  badgeTone = 'muted',
}: {
  item: PortalStreamItem
  community: Space
  compact?: boolean
  badge?: string
  badgeTone?: 'public' | 'muted'
}) {
  const cover = item.media[0]
  return (
    <Link className={compact ? 'hc-portal-card hc-portal-card-compact' : 'hc-portal-card'} href={item.href}>
      <span className="hc-portal-thumb" style={cover ? undefined : coverStyle(community)}>
        {cover ? <img src={cover} alt="" loading="lazy" /> : <span aria-hidden="true">{item.title?.[0] ?? '·'}</span>}
      </span>
      <span className="hc-portal-card-main">
        <span className="hc-portal-card-title">{item.title ?? item.excerpt}</span>
        {item.title ? <span className="hc-portal-card-excerpt">{item.excerpt}</span> : null}
        <span className="hc-portal-card-meta">
          {!item.anonymous ? (
            <Avatar
              name={item.authorName ?? '匿名'}
              color={item.authorColor ?? '#64748b'}
              image={item.authorImage}
              size={18}
            />
          ) : null}
          {authorLabel(item)}
          <time dateTime={new Date(item.createdAt).toISOString()} suppressHydrationWarning>
            {new Date(item.createdAt).toLocaleString()}
          </time>
          {typeof item.answerCount === 'number' ? <span>{item.answerCount} 个回答</span> : null}
          {badge ? (
            <span className={badgeTone === 'public' ? 'hc-vis-chip hc-vis-public' : 'hc-vis-chip hc-hidden-chip'}>
              {badge}
            </span>
          ) : null}
        </span>
      </span>
    </Link>
  )
}

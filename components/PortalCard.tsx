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
  chars,
  categoryLabel,
  likeCount,
  commentCount,
  coverPreset,
  dense = false,
}: {
  item: PortalStreamItem
  community: Space
  compact?: boolean
  badge?: string
  badgeTone?: 'public' | 'muted'
  /** Body characters for the "约 N 字" corner chrome. */
  chars?: number
  /** Human category label (blog topic / QA category). */
  categoryLabel?: string
  likeCount?: number
  commentCount?: number
  /** HC's board preset cover, used only when the post has no image of its own. */
  coverPreset?: string | null
  /** HC full-width card: word-count badge sits on the cover. */
  dense?: boolean
}) {
  const cover = item.media[0]
  const preset = cover ? null : coverPreset
  return (
    <Link
      className={[
        'hc-portal-card',
        compact ? 'hc-portal-card-compact' : '',
        dense ? 'hc-portal-card-dense' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      href={item.href}
    >
      <span className="hc-portal-thumb" style={cover || preset ? undefined : coverStyle(community)}>
        {/* Own image → board preset SVG → community-colour gradient. */}
        {cover ? (
          <img src={cover} alt="" loading="lazy" />
        ) : preset ? (
          <img className="hc-portal-preset" src={preset} alt="" loading="lazy" />
        ) : null}
        {dense && typeof chars === 'number' && chars > 0 ? (
          <span className="hc-portal-thumb-count">约 {chars} 字</span>
        ) : null}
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
          {categoryLabel ? <span>{categoryLabel}</span> : null}
          <time dateTime={new Date(item.createdAt).toISOString()} suppressHydrationWarning>
            {new Date(item.createdAt).toLocaleString()}
          </time>
          {typeof chars === 'number' && chars > 0 ? <span className="hc-portal-card-chars">约 {chars} 字</span> : null}
          {typeof item.answerCount === 'number' ? <span>{item.answerCount} 个回答</span> : null}
          {typeof likeCount === 'number' && likeCount > 0 ? <span>♥ {likeCount}</span> : null}
          {typeof commentCount === 'number' && commentCount > 0 ? <span>💬 {commentCount}</span> : null}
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

import Link from 'next/link'
import type { ExploreItem } from '@/lib/explore'
import { PROGRAM_CATEGORIES } from '@/lib/program-categories'
import { programIconText, programTileColor } from '@/lib/program-display'
import { Avatar } from './Avatar'

/**
 * The public-content feed on the 社区 landing page. Same card language as the community
 * feed, not a second app: the old standalone `/explore` page was visually unrelated.
 */
export function PublicFeed({ items, viewer }: { items: ExploreItem[]; viewer: boolean }) {
  if (items.length === 0) return <p className="hc-empty-line">还没有公开内容。</p>

  return (
    <div className="hc-feed">
      {items.map((item) => (
        <article key={item.id} className="hc-post">
          <header className="hc-post-head">
            <span className="hc-post-author hc-public-author">
              <Avatar
                name={item.authorName}
                color={item.authorColor}
                image={item.authorImage}
                size={22}
              />
              {item.authorName}
              <span className="hc-public-space">
                <Avatar
                  name={item.spaceName}
                  color={item.spaceAvatarColor}
                  image={item.spaceAvatarImage}
                  size={16}
                />
                {item.spaceName}
              </span>
            </span>
            <time className="hc-post-time" dateTime={new Date(item.createdAt).toISOString()}>
              {new Date(item.createdAt).toLocaleString()}
            </time>
          </header>
          {item.program ? (
            <Link className="hc-public-program" href={item.href}>
              <span
                className="hc-program-icon"
                style={{ background: programTileColor(item.program.title) }}
                aria-hidden="true"
              >
                {programIconText(item.program.title)}
              </span>
              <span className="hc-public-program-main">
                <span className="hc-public-title">{item.program.title}</span>
                <span className="hc-hint">
                  {PROGRAM_CATEGORIES.find((category) => category.key === item.program!.category)?.label ?? '其他'}
                </span>
              </span>
              <span className="hc-public-program-go">打开 →</span>
            </Link>
          ) : (
            <>
              {item.title ? (
                <h2 className="hc-public-title">
                  <Link href={item.href}>{item.title}</Link>
                </h2>
              ) : null}
              <p className="hc-post-body">{item.excerpt}</p>
            </>
          )}
          {item.cover ? (
            <Link className="hc-public-cover" href={item.href}>
              <img
                src={item.cover}
                alt=""
                className="hc-post-image"
                loading="lazy"
                data-hc-lightbox
              />
            </Link>
          ) : null}
          <footer className="hc-post-foot">
            <span className="hc-hint">{item.pluginName}</span>
            <Link className="hc-text-button" href={item.href}>
              {item.pluginId === 'blog' ? '阅读全文' : '查看'}
            </Link>
            {viewer ? (
              <Link className="hc-text-button" href={`/c/${item.spaceSlug}`}>
                进入社区
              </Link>
            ) : null}
          </footer>
        </article>
      ))}
    </div>
  )
}

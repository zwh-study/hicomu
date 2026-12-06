import Link from 'next/link'
import type { ExploreItem } from '@/lib/explore'
import { PROGRAM_CATEGORIES } from '@/lib/program-categories'
import { programIconText, programTileColor } from '@/lib/program-display'
import { Avatar } from './Avatar'

/**
 * The site-wide public feed on 探索. Cards, not a full-width text list: each item gets
 * a cover, a title and one line of context, and the grid reflows 1/2/3 columns with the
 * container — the same visual system as the blog and portal streams.
 */

const PLUGIN_LABEL: Record<string, string> = {
  blog: '博客',
  feed: '动态',
  qa: '问答',
  programs: '小程序',
}

function shortWhen(ts: number): string {
  // Server and client must agree — a locale/time string would hydrate-mismatch.
  const date = new Date(ts)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

function ItemCover({ item }: { item: ExploreItem }) {
  if (item.program) {
    return (
      <span className="hc-explore-cover hc-explore-cover-program">
        <span
          className="hc-explore-program-icon"
          style={{ background: programTileColor(item.program.title) }}
          aria-hidden="true"
        >
          {programIconText(item.program.title)}
        </span>
      </span>
    )
  }
  if (item.cover) {
    return (
      <span className="hc-explore-cover">
        <img src={item.cover} alt="" loading="lazy" />
      </span>
    )
  }
  // No image: a soft wash in the community's colour, with the plugin's mark. A giant
  // first character of the community name read as noise when several cards repeated it.
  return (
    <span
      className="hc-explore-cover hc-explore-cover-plain"
      style={{
        background: `linear-gradient(135deg, ${item.spaceAvatarColor}22, ${item.spaceAvatarColor}0d)`,
        color: item.spaceAvatarColor,
      }}
      aria-hidden="true"
    >
      <span className="hc-explore-cover-mark">
        {PLUGIN_LABEL[item.pluginId] ?? item.pluginName}
      </span>
    </span>
  )
}

export function PublicFeed({ items, viewer }: { items: ExploreItem[]; viewer: boolean }) {
  if (items.length === 0) return <p className="hc-empty-line">还没有公开内容。</p>

  return (
    <div className="hc-explore-grid">
      {items.map((item) => (
        <Link key={item.id} className="hc-explore-card" href={item.href}>
          <ItemCover item={item} />
          <span className="hc-explore-body">
            <span className="hc-explore-kind">
              {PLUGIN_LABEL[item.pluginId] ?? item.pluginName}
              <span className="hc-explore-space">{item.spaceName}</span>
            </span>
            {item.program ? (
              <>
                <span className="hc-explore-title">{item.program.title}</span>
                <span className="hc-explore-excerpt">
                  {PROGRAM_CATEGORIES.find((category) => category.key === item.program!.category)?.label ??
                    '其他'}
                  · 点开在沙箱里运行
                </span>
              </>
            ) : (
              <>
                {item.title ? <span className="hc-explore-title">{item.title}</span> : null}
                <span className={item.title ? 'hc-explore-excerpt' : 'hc-explore-title'}>
                  {item.excerpt}
                </span>
              </>
            )}
            <span className="hc-explore-meta">
              {item.program ? (
                <span className="hc-explore-go">点开玩玩 →</span>
              ) : (
                <Avatar
                  name={item.authorName}
                  color={item.authorColor}
                  image={item.authorImage}
                  size={16}
                />
              )}
              {!item.program ? <span>{item.authorName}</span> : null}
              <time dateTime={new Date(item.createdAt).toISOString()}>{shortWhen(item.createdAt)}</time>
            </span>
          </span>
        </Link>
      ))}
    </div>
  )
}

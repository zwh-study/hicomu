import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { ensureExploreSpace } from '@/lib/communities'
import { listPublicExplore } from '@/lib/explore'
import { applyManualOrder, getSpaceContentOrder } from '@/lib/content-order'
import { isSiteAdmin } from '@/lib/users'
import { Avatar } from '@/components/Avatar'
import { BackLink } from '@/components/BackLink'
import { ContentOrderButton } from '@/components/ContentOrderButton'

export default async function ExploreQaPage() {
  const user = await optionalUser()
  const prefs = user ? await getPrefs(user.username) : null
  if (prefs && !prefs.explore) {
    return (
      <section>
        <div className="hc-page-head">
          <BackLink fallback="/explore" label="探索" />
          <h1 className="hc-page-title">公开问答</h1>
        </div>
        <p className="hc-hint">
          探索已关闭，可在 <Link className="hc-link" href="/me/settings">我的 → 设置</Link> 重新打开。
        </p>
      </section>
    )
  }

  const space = await ensureExploreSpace()
  const [rawItems, manualOrder] = await Promise.all([
    listPublicExplore({ limit: 120, pluginIds: ['qa'] }),
    getSpaceContentOrder(space.id, 'qa'),
  ])
  const items = applyManualOrder(rawItems, manualOrder)
  const canSort = isSiteAdmin(user)

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/explore" label="探索" />
        <h1 className="hc-page-title">公开问答</h1>
        {canSort && items.length > 1 ? (
          <ContentOrderButton
            apiUrl="/api/explore/content-order"
            pluginId="qa"
            label="置顶"
            items={items.map((item) => ({
              id: item.id,
              title: item.title ?? item.excerpt,
              meta: item.spaceName,
            }))}
            pinnedIds={manualOrder}
          />
        ) : null}
      </div>
      {items.length === 0 ? (
        <p className="hc-empty-line">还没有公开问答。</p>
      ) : (
        <div className="hc-qa-shelf-list" style={{ marginTop: 12 }}>
          {items.map((item) => (
            <Link key={item.id} className="hc-qa-shelf-row" href={item.href}>
              <span className="hc-qa-chip hc-qa-chip-q" aria-hidden="true">
                问
              </span>
              <span className="hc-qa-shelf-main">
                <span className="hc-qa-shelf-title">{item.title ?? item.excerpt}</span>
                <span className="hc-qa-row-meta">
                  <Avatar
                    name={item.authorName}
                    color={item.authorColor}
                    image={item.authorImage}
                    size={16}
                  />
                  <span>{item.authorName}</span>
                  <span>{item.spaceName}</span>
                  {item.categoryLabel ? <span>{item.categoryLabel}</span> : null}
                  <span>{item.answerCount ?? 0} 个回答</span>
                  <time dateTime={new Date(item.createdAt).toISOString()} suppressHydrationWarning>
                    {new Date(item.createdAt).toLocaleDateString()}
                  </time>
                </span>
              </span>
              <span className="hc-qa-row-chevron" aria-hidden="true">
                ›
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

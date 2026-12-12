import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { ensureExploreSpace } from '@/lib/communities'
import { listPublicExplore } from '@/lib/explore'
import { applyManualOrder, getSpaceContentOrder } from '@/lib/content-order'
import { isSiteAdmin } from '@/lib/users'
import { programIconText, programTileColor } from '@/lib/program-display'
import { programCategoryLabel } from '@/lib/program-categories'
import { BackLink } from '@/components/BackLink'
import { ContentOrderButton } from '@/components/ContentOrderButton'

export default async function ExploreProgramsPage() {
  const user = await optionalUser()
  const prefs = user ? await getPrefs(user.username) : null
  if (prefs && !prefs.explore) {
    return (
      <section>
        <div className="hc-page-head">
          <BackLink fallback="/explore" label="探索" />
          <h1 className="hc-page-title">公开小程序</h1>
        </div>
        <p className="hc-hint">
          探索已关闭，可在 <Link className="hc-link" href="/me/settings">我的 → 设置</Link> 重新打开。
        </p>
      </section>
    )
  }

  const space = await ensureExploreSpace()
  const [rawItems, manualOrder] = await Promise.all([
    listPublicExplore({ limit: 120, pluginIds: ['programs'] }),
    getSpaceContentOrder(space.id, 'programs'),
  ])
  const items = applyManualOrder(rawItems, manualOrder)
  const canSort = isSiteAdmin(user)

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/explore" label="探索" />
        <h1 className="hc-page-title">公开小程序</h1>
        {canSort && items.length > 1 ? (
          <ContentOrderButton
            apiUrl="/api/explore/content-order"
            pluginId="programs"
            label="置顶"
            items={items.map((item) => ({
              id: item.id,
              title: item.title ?? '小程序',
              meta: item.spaceName,
            }))}
            pinnedIds={manualOrder}
          />
        ) : null}
      </div>
      {items.length === 0 ? (
        <p className="hc-empty-line">还没有公开小程序。</p>
      ) : (
        <div className="hc-program-grid hc-program-grid-shelf" style={{ marginTop: 12 }}>
          {items.map((item) => (
            <Link key={`${item.spaceId}-${item.id}`} className="hc-program-tile" href={item.href}>
              <span
                className="hc-program-icon"
                style={{ background: programTileColor(item.title ?? '·') }}
                aria-hidden="true"
              >
                {programIconText(item.title ?? '·')}
              </span>
              <span className="hc-program-tile-name">{item.title}</span>
              <span className="hc-hint" style={{ fontSize: 11 }}>
                {item.spaceName}
                {item.program?.category ? ` · ${programCategoryLabel(item.program.category)}` : ''}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

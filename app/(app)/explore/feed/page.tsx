import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { listPublicExplore } from '@/lib/explore'
import { Avatar } from '@/components/Avatar'
import { BackLink } from '@/components/BackLink'

export default async function ExploreFeedPage() {
  const user = await optionalUser()
  const prefs = user ? await getPrefs(user.username) : null
  if (prefs && !prefs.explore) {
    return (
      <section>
        <div className="hc-page-head">
          <BackLink fallback="/explore" label="探索" />
          <h1 className="hc-page-title">公开动态</h1>
        </div>
        <p className="hc-hint">
          探索已关闭，可在 <Link className="hc-link" href="/me/settings">我的 → 设置</Link> 重新打开。
        </p>
      </section>
    )
  }

  const items = await listPublicExplore({ limit: 60, pluginIds: ['feed'] })

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/explore" label="探索" />
        <h1 className="hc-page-title">公开动态</h1>
      </div>
      {items.length === 0 ? (
        <p className="hc-empty-line">还没有公开动态。</p>
      ) : (
        <div className="hc-list" style={{ marginTop: 12 }}>
          {items.map((item) => (
            <article key={item.id} id={`post-${item.id}`} className="hc-card">
              <div className="hc-post-head">
                <Avatar
                  name={item.authorName}
                  color={item.authorColor}
                  image={item.authorImage}
                  size={28}
                />
                <div className="hc-post-meta">
                  <strong>{item.authorName}</strong>
                  <span className="hc-hint">
                    {' · '}
                    <Link className="hc-link" href={item.communityHref}>
                      {item.spaceName}
                    </Link>
                    {' · '}
                    <time dateTime={new Date(item.createdAt).toISOString()} suppressHydrationWarning>
                      {new Date(item.createdAt).toLocaleString()}
                    </time>
                  </span>
                </div>
              </div>
              {item.body ? <p className="hc-post-body">{item.body}</p> : null}
              {item.media.length > 0 ? (
                <div className="hc-post-media">
                  {item.media.map((url) => (
                    <img key={url} src={url} alt="" className="hc-post-image" loading="lazy" data-hc-lightbox />
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

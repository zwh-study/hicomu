import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { listPublicExplore } from '@/lib/explore'
import { PublicFeed } from '@/components/PublicFeed'

/**
 * 探索 is its own tab, but it lives INSIDE the app shell — the old standalone page with
 * its own header was the "突兀" part. It is an information feed of public content; the
 * tab can be turned off in 设置, and then this page explains how to bring it back.
 */
export default async function ExplorePage() {
  const user = await optionalUser()
  const prefs = user ? await getPrefs(user.username) : null
  const enabled = !prefs || prefs.explore
  const items = enabled ? await listPublicExplore(30) : []

  return (
    <section>
      <div className="hc-page-head">
        <h1 className="hc-page-title">探索</h1>
      </div>
      {enabled ? (
        <>
          <p className="hc-hint">公开社区里被标为「公开」的内容；未登录也能看。</p>
          {!user ? (
            <p className="hc-hint">
              <Link className="hc-link" href="/login">
                登录
              </Link>
              或
              <Link className="hc-link" href="/register">
                注册
              </Link>
              后可以进入社区参与。
            </p>
          ) : null}
          <PublicFeed items={items} viewer={Boolean(user)} />
        </>
      ) : (
        <p className="hc-hint">
          探索已关闭。可以在
          <Link className="hc-link" href="/me/settings">
            我的 → 设置
          </Link>
          重新打开。
        </p>
      )}
    </section>
  )
}

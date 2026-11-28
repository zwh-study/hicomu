import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { getHomeForUser } from '@/lib/communities'
import { listFriendUsernames } from '@/lib/dm'
import { LogoutButton } from '@/components/LogoutButton'
import { CreateHomeForm } from '@/components/CreateHomeForm'
import { Avatar } from '@/components/Avatar'

const THEME_LABEL: Record<string, string> = { system: '跟随系统', light: '浅色', dark: '深色' }
const DENSITY_LABEL: Record<string, string> = { comfortable: '舒适', compact: '紧凑' }
const HOME_VISIBILITY_LABEL: Record<string, string> = {
  self: '仅自己',
  friends: '朋友可见',
  public: '公开',
}

/**
 * The personal layer. Guests get the login/register entry here (the shell itself is
 * guest-accessible). For signed-in users the inline editor is gone — 编辑资料 and 设置
 * have their own URLs so the page stays a clean index.
 */
export default async function MePage() {
  const user = await optionalUser()

  if (!user) {
    return (
      <section>
        <div className="hc-page-head">
          <h1 className="hc-page-title">我的</h1>
        </div>
        <div className="hc-card">
          <h2 className="hc-section-title">登录 HiComu</h2>
          <p className="hc-hint">登录后可以加入社区、发消息、编辑资料。</p>
          <p className="hc-auth-actions">
            <Link className="hc-button" href="/login">
              登录
            </Link>
            <Link className="hc-text-button" href="/register">
              用邀请码注册
            </Link>
          </p>
        </div>
      </section>
    )
  }

  const [prefs, home, friends] = await Promise.all([
    getPrefs(user.username),
    getHomeForUser(user.username),
    listFriendUsernames(user.username),
  ])

  return (
    <section>
      <header className="hc-me-head">
        <Avatar
          className="hc-me-avatar"
          name={user.displayName}
          color={user.avatarColor}
          image={user.avatarImage}
        />
        <span className="hc-me-identity">
          <h1 className="hc-me-name">{user.displayName}</h1>
          <span className="hc-me-username">@{user.username}</span>
        </span>
      </header>

      <div className="hc-list">
        <Link className="hc-list-row" href="/me/profile">
          <span className="hc-list-main">编辑资料</span>
          <span className="hc-hint hc-me-prefs">显示名 · 头像颜色 / 图片</span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
        <Link className="hc-list-row" href="/me/settings">
          <span className="hc-list-main">设置</span>
          <span className="hc-hint hc-me-prefs">
            {THEME_LABEL[prefs.theme] ?? prefs.theme} · {DENSITY_LABEL[prefs.density] ?? prefs.density} · 探索
            {prefs.explore ? '开' : '关'}
          </span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
        <Link className="hc-list-row" href="/me/friends">
          <span className="hc-list-main">私友</span>
          <span className="hc-hint hc-me-prefs">{friends.length} 位 · 退出社区也保留</span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
        {home ? (
          <Link className="hc-list-row" href={`/h/${home.slug}`}>
            <span className="hc-list-main">我的家</span>
            <span className="hc-hint hc-me-prefs">
              {home.name} · {HOME_VISIBILITY_LABEL[home.visibility] ?? home.visibility}
            </span>
            <span className="hc-list-arrow" aria-hidden="true">
              →
            </span>
          </Link>
        ) : null}
        <Link className="hc-list-row" href="/communities/new">
          <span className="hc-list-main">创建社区</span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      </div>

      {home ? null : (
        <CreateHomeForm
          defaultName={`${user.displayName} 的家`}
          defaultSlug={user.username.replace(/_/g, '-')}
        />
      )}

      <div className="hc-me-foot">
        <LogoutButton />
      </div>
    </section>
  )
}

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { ensureHomeForUser } from '@/lib/communities'
import { listFriendUsernames } from '@/lib/dm'
import { listApprovedCommunityPlugins } from '@/lib/community-plugins'
import { LogoutButton } from '@/components/LogoutButton'
import { RestartTourRow } from '@/components/RestartTourRow'
import { Avatar } from '@/components/Avatar'

const THEME_LABEL: Record<string, string> = { system: '跟随系统', light: '浅色', dark: '深色' }
const HOME_VISIBILITY_LABEL: Record<string, string> = {
  self: '仅自己',
  friends: '朋友可见',
  public: '公开',
}

/**
 * The personal layer, signed-in only. Guests are sent to the site home (which carries
 * the login/register entry); 编辑资料 and 设置 have their own URLs so this page stays a
 * clean index.
 */
export default async function MePage() {
  const user = await optionalUser()
  if (!user) redirect('/communities')

  const [prefs, home, friends, publicPlugins] = await Promise.all([
    getPrefs(user.username),
    // A home is a default product, not something to create first.
    ensureHomeForUser(user.username, user.displayName),
    listFriendUsernames(user.username),
    listApprovedCommunityPlugins(),
  ])

  return (
    <section>
      <header className="hc-me-head">
        <Avatar
          className="hc-me-avatar"
          name={user.displayName}
          color={user.avatarColor}
          image={user.avatarImage}
          href={`/h/${user.username}`}
        />
        <span className="hc-me-identity">
          <h1 className="hc-me-name">{user.displayName}</h1>
          <span className="hc-me-username">HC号：{user.username}</span>
        </span>
      </header>

      <h2 className="hc-section-title" style={{ marginTop: 20 }}>
        我的空间
      </h2>
      <div className="hc-list">
        {home ? (
          <Link className="hc-list-row" href={`/h/${home.slug}`}>
            <span className="hc-list-main">我的家</span>
            <span className="hc-hint hc-me-prefs">
              个人主页 · {HOME_VISIBILITY_LABEL[home.visibility] ?? home.visibility}
            </span>
            <span className="hc-list-arrow" aria-hidden="true">
              →
            </span>
          </Link>
        ) : null}
        <Link className="hc-list-row" href="/communities/new">
          <span className="hc-list-main">创建或加入社区</span>
          <span className="hc-hint hc-me-prefs">建站或输入邀请码</span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      </div>

      <h2 className="hc-section-title" style={{ marginTop: 20 }}>
        社交与工具
      </h2>
      <div className="hc-list">
        <Link className="hc-list-row" href="/me/friends">
          <span className="hc-list-main">好友（私信）</span>
          <span className="hc-hint hc-me-prefs">{friends.length} 位</span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
        <Link className="hc-list-row" href="/me/invites">
          <span className="hc-list-main">我的邀请码</span>
          <span className="hc-hint hc-me-prefs">每月 5 个</span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
        <Link className="hc-list-row" href="/plugins">
          <span className="hc-list-main">公共插件库</span>
          <span className="hc-hint hc-me-prefs">
            {publicPlugins.length > 0 ? `${publicPlugins.length} 个可用 · 预览与安装` : '发现、分享与复用插件'}
          </span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      </div>

      <h2 className="hc-section-title" style={{ marginTop: 20 }}>
        账号与偏好
      </h2>
      <div className="hc-list">
        <Link className="hc-list-row" href="/me/profile">
          <span className="hc-list-main">编辑资料</span>
          <span className="hc-hint hc-me-prefs">昵称和头像</span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
        <Link className="hc-list-row" href="/me/settings">
          <span className="hc-list-main">设置</span>
          <span className="hc-hint hc-me-prefs">
            {THEME_LABEL[prefs.theme] ?? prefs.theme} · 探索{prefs.explore ? '开' : '关'}
          </span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
        <RestartTourRow />
      </div>

      <details style={{ marginTop: 20 }}>
        <summary
          className="hc-section-title"
          style={{ margin: 0, cursor: 'pointer', listStyle: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <span>关于与协议</span>
          <span className="hc-hint" style={{ fontSize: 12, fontWeight: 400 }}>
            展开 ▾
          </span>
        </summary>
        <div className="hc-list" style={{ marginTop: 8 }}>
          <Link className="hc-list-row" href="/contact">
            <span className="hc-list-main">联系我们与反馈</span>
            <span className="hc-hint hc-me-prefs">问题反馈与支持</span>
            <span className="hc-list-arrow" aria-hidden="true">
              →
            </span>
          </Link>
          <Link className="hc-list-row" href="/privacy">
            <span className="hc-list-main">隐私政策</span>
            <span className="hc-hint hc-me-prefs">数据收集与权限说明</span>
            <span className="hc-list-arrow" aria-hidden="true">
              →
            </span>
          </Link>
          <Link className="hc-list-row" href="/terms">
            <span className="hc-list-main">用户协议</span>
            <span className="hc-hint hc-me-prefs">使用规范与条款</span>
            <span className="hc-list-arrow" aria-hidden="true">
              →
            </span>
          </Link>
        </div>
      </details>

      <div className="hc-me-foot">
        <LogoutButton />
      </div>
    </section>
  )
}

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import {
  ensureHomeForUser,
  getMembership,
  listCommunitiesForUser,
} from '@/lib/communities'
import { listFriendUsernames } from '@/lib/dm'
import { LogoutButton } from '@/components/LogoutButton'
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

  const [prefs, home, friends] = await Promise.all([
    getPrefs(user.username),
    // A home is a default product, not something to create first.
    ensureHomeForUser(user.username, user.displayName),
    listFriendUsernames(user.username),
  ])

  // Plugin development is only meaningful for community builders and above.
  let canBuildPlugins = false
  for (const community of await listCommunitiesForUser(user.username)) {
    const membership = await getMembership(community.id, user.username)
    if (
      membership &&
      (membership.role === 'owner' || membership.role === 'admin' || membership.role === 'builder')
    ) {
      canBuildPlugins = true
      break
    }
  }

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

      <div className="hc-list">
        <Link className="hc-list-row" href="/me/profile">
          <span className="hc-list-main">编辑资料</span>
          <span className="hc-hint hc-me-prefs">用户名和头像</span>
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
        <Link className="hc-list-row" href="/me/friends">
          <span className="hc-list-main">私友</span>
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
        {canBuildPlugins ? (
          <Link className="hc-list-row" href="/me/plugins">
            <span className="hc-list-main">插件开发</span>
            <span className="hc-hint hc-me-prefs">写社区插件，提交审核</span>
            <span className="hc-list-arrow" aria-hidden="true">
              →
            </span>
          </Link>
        ) : null}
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
          <span className="hc-list-main">创建或加入社区</span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      </div>

      <div className="hc-me-foot">
        <LogoutButton />
      </div>
    </section>
  )
}

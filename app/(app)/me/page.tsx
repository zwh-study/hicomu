import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { LogoutButton } from '@/components/LogoutButton'

const THEME_LABEL: Record<string, string> = { system: '跟随系统', light: '浅色', dark: '深色' }
const DENSITY_LABEL: Record<string, string> = { comfortable: '舒适', compact: '紧凑' }

/**
 * The personal layer: identity up top, then the two things it can change (appearance)
 * and leave (logout). It wears the global palette, never a community's.
 */
export default async function MePage() {
  const user = await requireUser()
  const prefs = await getPrefs(user.username)

  return (
    <section>
      <header className="hc-me-head">
        <span className="hc-avatar hc-me-avatar" style={{ background: user.avatarColor }} aria-hidden="true">
          {user.displayName.slice(0, 1)}
        </span>
        <span className="hc-me-identity">
          <h1 className="hc-me-name">{user.displayName}</h1>
          <span className="hc-me-username">@{user.username}</span>
        </span>
      </header>

      <div className="hc-list">
        <Link className="hc-list-row" href="/me/appearance">
          <span className="hc-list-main">外观</span>
          <span className="hc-hint hc-me-prefs">
            {THEME_LABEL[prefs.theme] ?? prefs.theme} · {DENSITY_LABEL[prefs.density] ?? prefs.density}
          </span>
          <span className="hc-list-arrow" aria-hidden="true">
            →
          </span>
        </Link>
        <Link className="hc-list-row" href="/communities/new">
          <span className="hc-list-main">创建社区</span>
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

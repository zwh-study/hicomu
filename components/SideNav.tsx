'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ResolvedPersonalTab } from '@/lib/personal-plugins'
import type { Space, CommunityRole } from '@/lib/types'
import { activeTab, NAV_TABS, NavIcon } from './BottomTabs'
import { CommunitySwitcher } from './CommunitySwitcher'

/**
 * The wide-screen rail, modelled on HC's blog-mode sidebar (that project's ModeFrame):
 * an icon+label column that takes over navigation on desktop while the bottom tabs bow
 * out. Hidden below 760px by CSS, so it costs nothing on a phone.
 *
 * The community switcher lives at the top of this rail rather than in the top bar —
 * on a wide screen the switcher is the primary "where am I" control, and leaving it in
 * the top bar would put two navigation columns side by side.
 */
export function SideNav({
  current,
  communities,
  roles,
  routes,
  signedIn = true,
  showExplore = true,
  unreadMessages = 0,
  personalTabs = [],
}: {
  current: Space | null
  communities: Space[]
  roles: Record<string, CommunityRole>
  routes: Record<string, string[]>
  signedIn?: boolean
  showExplore?: boolean
  unreadMessages?: number
  personalTabs?: ResolvedPersonalTab[]
}) {
  const pathname = usePathname() || ''
  const active = activeTab(pathname)
  const tabs = NAV_TABS.filter((tab) => {
    if (!showExplore && tab.href === '/explore') return false
    if (!signedIn && (tab.href === '/messages' || tab.href === '/me')) return false
    return true
  })

  return (
    <nav className="hc-side" aria-label="主导航">
      <div className="hc-side-head">
        {current ? (
          <CommunitySwitcher current={current} communities={communities} roles={roles} routes={routes} />
        ) : (
          <Link href="/communities" className="hc-side-brand">
            HiComu
          </Link>
        )}
      </div>

      <div className="hc-side-items">
        {tabs.map((tab) => {
          const on = tab === active
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={on ? 'hc-side-item hc-side-item-on' : 'hc-side-item'}
              aria-current={on ? 'page' : undefined}
            >
              <NavIcon icon={tab.icon} />
              <span>{tab.label}</span>
              {tab.href === '/messages' && unreadMessages > 0 ? (
                <span className="hc-tab-badge">{unreadMessages > 99 ? '99+' : unreadMessages}</span>
              ) : null}
            </Link>
          )
        })}
        {personalTabs.map((pt) => {
          const on = pathname === pt.href || pathname.startsWith(`${pt.href}/`)
          return (
            <Link
              key={pt.id}
              href={pt.href}
              className={on ? 'hc-side-item hc-side-item-on' : 'hc-side-item'}
              aria-current={on ? 'page' : undefined}
            >
              <NavIcon icon="plugin" />
              <span>{pt.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

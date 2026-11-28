'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { Community, CommunityRole } from '@/lib/types'
import { activeTab, NAV_TABS } from './BottomTabs'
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
}: {
  current: Community | null
  communities: Community[]
  roles: Record<string, CommunityRole>
}) {
  const pathname = usePathname() || ''
  const active = activeTab(pathname)

  return (
    <nav className="hc-side" aria-label="主导航">
      <div className="hc-side-head">
        {current ? (
          <CommunitySwitcher current={current} communities={communities} roles={roles} />
        ) : (
          <Link href="/communities" className="hc-side-brand">
            HiComu
          </Link>
        )}
      </div>

      <div className="hc-side-items">
        {NAV_TABS.map((tab) => {
          const on = tab === active
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={on ? 'hc-side-item hc-side-item-on' : 'hc-side-item'}
              aria-current={on ? 'page' : undefined}
            >
              {tab.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

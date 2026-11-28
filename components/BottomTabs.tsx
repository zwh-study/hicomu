'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

export type NavTab = { href: string; label: string; match: (pathname: string) => boolean }

/**
 * The single source of navigation truth, shared by the bottom tabs (narrow) and the
 * sidebar (wide). Both render from this list so the active state can never disagree
 * between the two layouts — a second copy of the matching rules would drift the moment
 * a new route lands.
 */
export const NAV_TABS: NavTab[] = [
  {
    href: '/communities',
    label: '社区',
    match: (pathname) =>
      pathname === '/communities' ||
      pathname.startsWith('/communities/') ||
      pathname.startsWith('/c/'),
  },
  {
    href: '/messages',
    label: '消息',
    match: (pathname) => pathname === '/messages' || pathname.startsWith('/messages/'),
  },
  { href: '/me', label: '我的', match: (pathname) => pathname === '/me' || pathname.startsWith('/me/') },
]

export function activeTab(pathname: string): NavTab | null {
  return NAV_TABS.find((tab) => tab.match(pathname)) ?? null
}

/**
 * Three persistent tabs, narrow screens only. They stay mounted for the whole `(app)`
 * lifetime; wide screens hide them via CSS and show the sidebar instead.
 */
export function BottomTabs() {
  const pathname = usePathname() || ''
  const active = activeTab(pathname)
  return (
    <nav className="hc-tabs" aria-label="主导航">
      {NAV_TABS.map((tab) => {
        const on = tab === active
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={on ? 'hc-tab hc-tab-active' : 'hc-tab'}
            aria-current={on ? 'page' : undefined}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}

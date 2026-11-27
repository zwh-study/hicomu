'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const tabs = [
  { href: '/communities', label: '社区' },
  { href: '/messages', label: '消息' },
  { href: '/me', label: '我的' },
]

/**
 * Three persistent tabs. They stay mounted for the whole `(app)` lifetime — the shell
 * never unmounts them, so the active state is derived from the live pathname.
 */
export function BottomTabs() {
  const pathname = usePathname() || ''
  return (
    <nav className="hc-tabs" aria-label="主导航">
      {tabs.map((tab) => {
        const active =
          pathname === tab.href ||
          pathname.startsWith(`${tab.href}/`) ||
          (tab.href === '/communities' && pathname.startsWith('/c/'))
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={active ? 'hc-tab hc-tab-active' : 'hc-tab'}
            aria-current={active ? 'page' : undefined}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}

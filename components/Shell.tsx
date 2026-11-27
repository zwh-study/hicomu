'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import type { Community, CommunityRole, Prefs, PublicUser } from '@/lib/types'
import { BottomTabs } from './BottomTabs'
import { CommunitySwitcher } from './CommunitySwitcher'

// Fallbacks used outside a themed community (消息 / 我的 / ingress).
const PERSONAL_BG = { light: '#f5f7fb', dark: '#0f172a' }
const PERSONAL_SURFACE = { light: '#ffffff', dark: '#1e293b' }
const PERSONAL_TEXT = { light: '#1f2937', dark: '#e2e8f0' }

type CssVars = React.CSSProperties & Record<`--hc-${string}`, string>

/**
 * App shell: top bar, scrolling main, and the always-visible bottom tabs.
 *
 * The current community is derived from the URL (`/c/<slug>`) on the client — the
 * server layout can't read the pathname, so the community list is passed in and matched
 * here. This keeps the wallpaper honest even when the "last visited" cookie is stale.
 */
export function Shell({
  user,
  communities,
  roles,
  prefs,
  children,
}: {
  user: PublicUser
  communities: Community[]
  roles: Record<string, CommunityRole>
  prefs: Prefs
  children: React.ReactNode
}) {
  const pathname = usePathname() || ''
  // Start light so the server HTML and first client render agree; the effect fixes it.
  const [systemDark, setSystemDark] = useState(false)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const slug = pathname.match(/^\/c\/([^/]+)/)?.[1] ?? null
  const current = slug ? communities.find((community) => community.slug === slug) ?? null : null
  const insideCommunity = Boolean(slug) && Boolean(current)

  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && systemDark)

  // Inside a community the page wears that community's colours. Personal dark mode wins
  // on background/surface/text (readability beats atmosphere) while the community
  // primary and radius still identify the place.
  const vars: CssVars = current
    ? {
        '--hc-primary': current.theme.primary,
        '--hc-bg': dark ? PERSONAL_BG.dark : current.theme.bg,
        '--hc-surface': dark ? PERSONAL_SURFACE.dark : current.theme.surface,
        '--hc-text': dark ? PERSONAL_TEXT.dark : current.theme.text,
        '--hc-radius': `${current.theme.radius}px`,
      }
    : {
        '--hc-bg': dark ? PERSONAL_BG.dark : PERSONAL_BG.light,
        '--hc-surface': dark ? PERSONAL_SURFACE.dark : PERSONAL_SURFACE.light,
        '--hc-text': dark ? PERSONAL_TEXT.dark : PERSONAL_TEXT.light,
      }

  return (
    <div
      className="hc-app"
      data-theme={dark ? 'dark' : 'light'}
      data-density={prefs.density}
      style={vars}
    >
      <header className="hc-topbar">
        {insideCommunity && current ? (
          <CommunitySwitcher current={current} communities={communities} roles={roles} />
        ) : (
          <span className="hc-brand">HiComu</span>
        )}
        <span className="hc-user">{user.displayName}</span>
      </header>
      <main className="hc-main">{children}</main>
      <BottomTabs />
    </div>
  )
}

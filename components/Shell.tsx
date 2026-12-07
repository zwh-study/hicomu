'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import type { Space, CommunityRole, Prefs, PublicUser } from '@/lib/types'
import { installImageRescue } from '@/lib/image-rescue'
import { Avatar } from './Avatar'
import { BottomTabs } from './BottomTabs'
import { SideNav } from './SideNav'
import { CommunitySwitcher } from './CommunitySwitcher'
import { MessageBanner } from './MessageBanner'
import { NavCounter } from './NavCounter'
import { ImageLightbox } from './ImageLightbox'
import { SiteAnnouncement } from './SiteAnnouncement'
import { ScrollRestoration } from './ScrollRestoration'
import { RefreshOnReturn } from './RefreshOnReturn'

// Fallbacks used outside a themed community (消息 / 我的 / ingress).
const PERSONAL_BG = { light: '#f7f8fa', dark: '#090d16' }
const PERSONAL_SURFACE = { light: '#ffffff', dark: '#141b2b' }
const PERSONAL_TEXT = { light: '#141820', dark: '#eef2f9' }

type CssVars = React.CSSProperties & Record<`--hc-${string}`, string>

/**
 * App shell.
 *
 * Two layouts share one navigation model (see NAV_TABS in BottomTabs):
 *   · narrow — top bar with the community switcher, content, bottom tabs;
 *   · wide   — a 200px rail on the left carrying the switcher and the tabs, a slimmer
 *              top bar, and a wider content column. The bottom tabs are hidden by CSS.
 *
 * The switch is a CONTAINER query, not a media query: this app is meant to be embedded
 * in another page's iframe, where the window is wide but our frame is not. Matching on
 * the container keeps the layout honest in both cases (the same trap HC hit).
 *
 * The current community is derived from the URL (`/c/<slug>`) on the client — the
 * server layout can't read the pathname, so the community list is passed in and matched
 * here. This keeps the wallpaper honest even when the "last visited" cookie is stale.
 */
export function Shell({
  user,
  communities,
  roles,
  routes,
  prefs,
  selectedSpaceId,
  exploreSpace = null,
  unreadMessages = 0,
  children,
}: {
  user: PublicUser | null
  communities: Space[]
  roles: Record<string, CommunityRole>
  routes: Record<string, string[]>
  prefs: Prefs
  /** The community chosen in the switcher; DMs wear its colours. */
  selectedSpaceId?: string | null
  /** The site explore Space; `/explore` wears its colours instead of the last community's. */
  exploreSpace?: Space | null
  /** Unread conversations/messages (excluding muted) for the nav badge. */
  unreadMessages?: number
  children: React.ReactNode
}) {
  const pathname = usePathname() || ''
  const router = useRouter()
  const appRef = useRef<HTMLDivElement>(null)
  // Start light so the server HTML and first client render agree; the effect fixes it.
  const [systemDark, setSystemDark] = useState(false)
  const [liveUnread, setLiveUnread] = useState(unreadMessages)
  useEffect(() => {
    setLiveUnread(unreadMessages)
  }, [unreadMessages])
  const knownCommunityIdsKey = communities
    .map((c) => c.id)
    .sort()
    .join(',')
  const knownCommunityIdsRef = useRef(knownCommunityIdsKey)
  knownCommunityIdsRef.current = knownCommunityIdsKey
  const lastRefreshKeyRef = useRef('')
  const [toneVeil, setToneVeil] = useState<{
    dir: 'dark-to-light' | 'light-to-dark'
    seq: number
  } | null>(null)

  // 图片兜底（见 lib/image-rescue.ts）：有些内嵌壳只拦 <img>，fetch 仍通。
  // 挂在壳上而不是每个组件里 —— 头像、动态图、聊天图都是裸 <img>，一处覆盖全部。
  useEffect(() => installImageRescue(), [])

  // Single global source of truth for smooth cross-tone transitions across ALL pages
  // (dark home <-> light /me <-> light community <-> dark community), avoiding stale
  // sessionStorage state when passing through non-space routes like `/me` or `/messages`.
  useEffect(() => {
    const el = appRef.current
    if (!el) return
    const readTone = (): 'light' | 'dark' => {
      const spaceTone = el.getAttribute('data-space-tone')
      if (spaceTone === 'dark' || spaceTone === 'light') return spaceTone
      return el.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
    }
    let prevTone = readTone()
    const mountedAt = Date.now()
    let seq = 0
    let timer: number | null = null

    const observer = new MutationObserver(() => {
      const nextTone = readTone()
      if (nextTone === prevTone) return
      const prev = prevTone
      prevTone = nextTone
      // Skip initial system-theme hydration and Studio preview-tab toggling.
      if (Date.now() - mountedAt < 180) return
      if (el.getAttribute('data-space-previewing') === 'true') return
      seq += 1
      const dir = prev === 'dark' && nextTone === 'light' ? 'dark-to-light' : 'light-to-dark'
      setToneVeil({ dir, seq })
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => setToneVeil(null), 520)
    })
    observer.observe(el, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-space-tone'],
    })
    return () => {
      observer.disconnect()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [])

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

  // A community page always uses its own theme. 探索 has its own Space theme. Everywhere
  // else — messages, 我的 — the last confirmed community carries its colours, unless no
  // community was chosen.
  const selected = selectedSpaceId
    ? communities.find((community) => community.id === selectedSpaceId) ?? null
    : null
  const switchSpace = current ?? selected
  const isExplore = pathname === '/explore' || pathname.startsWith('/explore/')
  const styleSpace = isExplore && exploreSpace ? exploreSpace : switchSpace

  // Entering a community confirms it: persist it so the theme follows on the personal
  // pages too. The cookie is the same one the switcher writes.
  useEffect(() => {
    if (!insideCommunity || !current) return
    if (selectedSpaceId === current.id) return
    document.cookie = `hicomu_current_community=${encodeURIComponent(current.id)}; Path=/; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`
    router.refresh()
  }, [insideCommunity, current, selectedSpaceId, router])

  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && systemDark)

  // Inside a community (or a DM under the selected community) the page wears that
  // community's colours. Personal dark mode wins on background/surface/text (readability
  // beats atmosphere) while the community primary and radius still identify the place.
  const vars: CssVars = styleSpace
    ? {
        '--hc-primary': styleSpace.theme.primary,
        '--hc-bg': dark ? PERSONAL_BG.dark : styleSpace.theme.bg,
        '--hc-surface': dark ? PERSONAL_SURFACE.dark : styleSpace.theme.surface,
        '--hc-text': dark ? PERSONAL_TEXT.dark : styleSpace.theme.text,
        '--hc-radius': `${styleSpace.theme.radius}px`,
      }
    : {
        '--hc-bg': dark ? PERSONAL_BG.dark : PERSONAL_BG.light,
        '--hc-surface': dark ? PERSONAL_SURFACE.dark : PERSONAL_SURFACE.light,
        '--hc-text': dark ? PERSONAL_TEXT.dark : PERSONAL_TEXT.light,
      }

  return (
    <div
      ref={appRef}
      className="hc-app"
      data-theme={dark ? 'dark' : 'light'}
      data-density={prefs.density}
      style={vars}
    >
      {toneVeil ? (
        <div
          key={toneVeil.seq}
          className={`hc-tone-veil hc-tone-veil-${toneVeil.dir}`}
          aria-hidden="true"
        />
      ) : null}
      {/* Global: a message from anywhere slides down over whatever page you are on.
          Lives above the frame so it is not clipped by the scroll container. */}
      {user ? (
        <MessageBanner
          currentUserId={user.username}
          onUnreadChange={setLiveUnread}
          onCommunitiesSync={(spaceIds) => {
            const nextKey = [...spaceIds].sort().join(',')
            if (nextKey !== knownCommunityIdsRef.current && lastRefreshKeyRef.current !== nextKey) {
              lastRefreshKeyRef.current = nextKey
              router.refresh()
            }
          }}
        />
      ) : null}
      {user ? <NavCounter /> : null}
      <ImageLightbox />
      <ScrollRestoration />
      <RefreshOnReturn />
      <SiteAnnouncement />
      <div className="hc-frame">
        <SideNav
          current={switchSpace}
          communities={communities}
          roles={roles}
          routes={routes}
          showExplore={prefs.explore}
          unreadMessages={liveUnread}
        />
        <div className="hc-col">
          <header className="hc-topbar">
            {/* The switcher is the top bar's job only on narrow screens; wide screens
                carry it in the rail instead, so it is hidden here by CSS. */}
            <span className="hc-topbar-switcher">
              {switchSpace ? (
                <CommunitySwitcher current={switchSpace} communities={communities} roles={roles} routes={routes} />
              ) : (
                <span className="hc-brand">HiComu</span>
              )}
            </span>
            {user ? (
              <Link className="hc-user" href={`/h/${user.username}`} aria-label="进入我的家">
                <Avatar
                  className="hc-topbar-avatar"
                  name={user.displayName}
                  color={user.avatarColor}
                  image={user.avatarImage}
                  size={24}
                />
                {user.displayName}
              </Link>
            ) : (
              <span className="hc-user hc-user-guest">
                <Link href="/login">登录</Link>
                <Link href="/register">注册</Link>
              </span>
            )}
          </header>
          <main className="hc-main">{children}</main>
          <BottomTabs showExplore={prefs.explore} unreadMessages={liveUnread} />
        </div>
      </div>
    </div>
  )
}

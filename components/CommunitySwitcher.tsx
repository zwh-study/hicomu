'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import type { Space, CommunityRole } from '@/lib/types'
import { Avatar } from './Avatar'

function visibilityLabel(visibility: Space['visibility']): string {
  if (visibility === 'private') return '私密'
  if (visibility === 'unlisted') return '未列出'
  return '公开'
}

function roleLabel(role: CommunityRole | undefined): string {
  if (role === 'owner') return '站长'
  if (role === 'admin') return '管理员'
  if (role === 'builder') return '共建'
  return ''
}

type PopoverPos = {
  top: number
  left: number
  maxHeight: number
}

/**
 * The top-left community switcher: clicking the community name flows out a compact
 * dropdown tab anchored right beneath the trigger, without dimming the page.
 */
export function CommunitySwitcher({
  current,
  communities,
  roles,
  routes,
  onSelectCommunity,
  onNavigateStart,
  avatarSize,
}: {
  current: Space
  communities: Space[]
  roles: Record<string, CommunityRole>
  /** Enabled plugin nav routes per space id; used to preserve the current module. */
  routes: Record<string, string[]>
  onSelectCommunity?: (spaceId: string) => void
  onNavigateStart?: (href: string, spaceId?: string | null) => void
  avatarSize?: number
}) {
  const [open, setOpen] = useState(false)
  const [rendered, setRendered] = useState(false)
  const [pos, setPos] = useState<PopoverPos | null>(null)
  const [portalTarget, setPortalTarget] = useState<Element | null>(null)
  const router = useRouter()
  const pathname = usePathname() || ''
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const closeTimerRef = useRef<number | null>(null)

  const measure = useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const cardW = Math.min(268, viewportW - 24)
    const left = Math.max(12, Math.min(rect.left, viewportW - cardW - 12))
    const top = Math.max(8, rect.bottom + 6)
    const maxHeight = Math.max(160, Math.min(380, viewportH - top - 16))
    setPos({ top, left, maxHeight })
    setPortalTarget(el.closest('.hc-app') ?? document.body)
  }, [])

  const closePopover = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(() => {
      setRendered(false)
      closeTimerRef.current = null
    }, 150)
    if (restoreFocus) {
      triggerRef.current?.focus()
    }
  }, [])

  const openPopover = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    measure()
    setRendered(true)
    setOpen(true)
  }, [measure])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    }
  }, [])

  // Close cleanly if the route changes underneath.
  useEffect(() => {
    if (open) closePopover(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  useEffect(() => {
    if (!open) return

    const focusables = () => popoverRef.current?.querySelectorAll<HTMLElement>('button, a[href]')
    const onResizeOrScroll = () => measure()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closePopover(true)
        return
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = focusables()
        if (!items || items.length === 0) return
        event.preventDefault()
        const arr = Array.from(items)
        const idx = arr.indexOf(document.activeElement as HTMLElement)
        const nextIdx =
          event.key === 'ArrowDown'
            ? idx < 0 || idx === arr.length - 1
              ? 0
              : idx + 1
            : idx <= 0
              ? arr.length - 1
              : idx - 1
        arr[nextIdx]?.focus()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusables()
      if (!items || items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onResizeOrScroll)
    window.addEventListener('scroll', onResizeOrScroll, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResizeOrScroll)
      window.removeEventListener('scroll', onResizeOrScroll, true)
    }
  }, [open, measure, closePopover])

  function switchTo(community: Space) {
    closePopover(false)
    onSelectCommunity?.(community.id)
    if (community.id !== current.id) {
      // Remember the last visited community for the /communities landing redirect.
      // Fire-and-forget since onSelectCommunity persists cookie/localStorage synchronously.
      void fetch('/api/prefs/current-community', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ spaceId: community.id }),
      }).catch(() => undefined)
    }
    // On the personal pages (消息 / 探索 / 我的) the switcher is a theme selector: apply
    // the chosen community's colours in place instead of ejecting the user into a portal.
    if (!pathname.startsWith('/c/')) {
      router.refresh()
      return
    }
    // Preserve the current plugin: switching from the group chat must land in the new
    // community's group chat (the old behaviour always went to the portal, which felt
    // like a detour). If the target has no such plugin, fall back to its portal.
    const module = pathname.match(/^\/c\/[^/]+\/([^/]+)/)?.[1] ?? null
    const keep = module && routes[community.id]?.includes(module) ? `/${module}` : ''
    const targetHref = `/c/${community.slug}${keep}`
    onNavigateStart?.(targetHref, community.id)
    // A community switch is lateral, not a deeper page: replace the current history
    // entry so Back returns to the state BEFORE the conversation was opened (A), not
    // to the previous community's conversation (B).
    router.replace(targetHref)
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="hc-switcher"
        onClick={(event) => {
          event.stopPropagation()
          if (open) {
            closePopover(false)
          } else {
            openPopover()
          }
        }}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar name={current.name} color={current.theme.primary} image={current.avatarImage} size={avatarSize} />
        <span className="hc-switcher-name">{current.name}</span>
        <span className="hc-switcher-caret" aria-hidden="true">
          ⌄
        </span>
      </button>
      {rendered && pos && portalTarget
        ? createPortal(
            <>
              <div
                className="hc-switcher-dismiss"
                onClick={(event) => {
                  event.stopPropagation()
                  closePopover(false)
                }}
                aria-hidden="true"
              />
              <div
                ref={popoverRef}
                className="hc-switcher-popover"
                data-state={open ? 'open' : 'closing'}
                role="menu"
                aria-label="切换社区"
                style={{
                  top: pos.top,
                  left: pos.left,
                  maxHeight: pos.maxHeight,
                }}
                onClick={(event) => event.stopPropagation()}
              >
                <div className="hc-switcher-tab-list">
                  {communities.map((community) => {
                    const active = community.id === current.id
                    const role = roleLabel(roles[community.id])
                    return (
                      <button
                        key={community.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className={active ? 'hc-switcher-tab-row hc-switcher-tab-row-active' : 'hc-switcher-tab-row'}
                        onClick={() => switchTo(community)}
                      >
                        <Avatar
                          className="hc-switcher-tab-avatar"
                          name={community.name}
                          color={community.theme.primary}
                          image={community.avatarImage}
                          size={26}
                        />
                        <span className="hc-switcher-tab-meta">
                          <span className="hc-switcher-tab-name">{community.name}</span>
                          <span className="hc-switcher-tab-tags">
                            {visibilityLabel(community.visibility)}
                            {role ? ` · ${role}` : ''}
                          </span>
                        </span>
                        {active ? (
                          <span className="hc-check" aria-hidden="true">
                            ✓
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
                <Link
                  className="hc-switcher-tab-action"
                  href="/communities/new"
                  role="menuitem"
                  onClick={() => closePopover(false)}
                >
                  <span>创建或加入社区</span>
                  <span aria-hidden="true">→</span>
                </Link>
              </div>
            </>,
            portalTarget
          )
        : null}
    </>
  )
}

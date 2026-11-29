'use client'

import { useEffect, useRef, useState } from 'react'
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

/**
 * The top-bar control inside a community: tapping it opens a sheet of every community
 * the signed-in user belongs to. The remembered-community cookie is best-effort only;
 * navigation is driven by the URL, so the shell never depends on the cookie being fresh.
 */
export function CommunitySwitcher({
  current,
  communities,
  roles,
  routes,
}: {
  current: Space
  communities: Space[]
  roles: Record<string, CommunityRole>
  /** Enabled plugin nav routes per space id; used to preserve the current module. */
  routes: Record<string, string[]>
}) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const pathname = usePathname() || ''
  const triggerRef = useRef<HTMLButtonElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    // Move focus into the sheet, remember where it came from, and stop the page behind
    // the sheet from scrolling while it is up.
    const previous = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusables = () => sheetRef.current?.querySelectorAll<HTMLElement>('button, a[href]')
    focusables()?.[0]?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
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
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      ;(previous ?? triggerRef.current)?.focus()
    }
  }, [open])

  async function switchTo(community: Space) {
    setOpen(false)
    if (community.id !== current.id) {
      // Remember the last visited community for the /communities landing redirect.
      // A failure here must not block navigation.
      try {
        await fetch('/api/prefs/current-community', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ spaceId: community.id }),
        })
      } catch {
        // ignore — the cookie is a convenience only
      }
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
    // A community switch is lateral, not a deeper page: replace the current history
    // entry so Back returns to the state BEFORE the conversation was opened (A), not
    // to the previous community's conversation (B).
    router.replace(`/c/${community.slug}${keep}`)
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="hc-switcher"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Avatar name={current.name} color={current.theme.primary} image={current.avatarImage} />
        <span className="hc-switcher-name">{current.name}</span>
        <span className="hc-switcher-caret" aria-hidden="true">
          ⌄
        </span>
      </button>
      {open && (
        <div className="hc-sheet-backdrop" onClick={() => setOpen(false)}>
          <div
            ref={sheetRef}
            className="hc-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="切换社区"
            onClick={(event) => event.stopPropagation()}
          >
            {communities.map((community) => {
              const active = community.id === current.id
              const role = roleLabel(roles[community.id])
              return (
                <button
                  key={community.id}
                  type="button"
                  className={active ? 'hc-community-row hc-community-row-active' : 'hc-community-row'}
                  onClick={() => switchTo(community)}
                  aria-current={active ? 'true' : undefined}
                >
                  <Avatar
                    name={community.name}
                    color={community.theme.primary}
                    image={community.avatarImage}
                  />
                  <span className="hc-community-meta">
                    <span className="hc-community-name">{community.name}</span>
                    <span className="hc-community-tags">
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
            <Link className="hc-sheet-action" href="/communities/new" onClick={() => setOpen(false)}>
              创建或加入社区 <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      )}
    </>
  )
}

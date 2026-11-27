'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import type { Community, CommunityRole } from '@/lib/types'

function visibilityLabel(visibility: Community['visibility']): string {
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
}: {
  current: Community
  communities: Community[]
  roles: Record<string, CommunityRole>
}) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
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

  async function switchTo(community: Community) {
    setOpen(false)
    if (community.id !== current.id) {
      // Remember the last visited community for the /communities landing redirect.
      // A failure here must not block navigation.
      try {
        await fetch('/api/prefs/current-community', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId: community.id }),
        })
      } catch {
        // ignore — the cookie is a convenience only
      }
    }
    router.push(`/c/${community.slug}`)
    router.refresh()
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
        <span className="hc-avatar" style={{ background: current.theme.primary }} aria-hidden="true">
          {current.name.slice(0, 1)}
        </span>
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
                  <span
                    className="hc-avatar"
                    style={{ background: community.theme.primary }}
                    aria-hidden="true"
                  >
                    {community.name.slice(0, 1)}
                  </span>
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

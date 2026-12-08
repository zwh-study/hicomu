'use client'

import { useEffect, useState } from 'react'

interface Announcement {
  id: string
  title: string
  body: string
  updatedAt: number
}

const DISMISS_PREFIX = 'hicomu-announcement-dismissed:'

/**
 * Site-wide announcement popup. It lives inside the shell's `--hc-*` variables, so the
 * card follows the current community theme (and personal dark mode) without its own
 * palette. Dismissal is per revision (`updatedAt`), so a new announcement pops again.
 */
export function SiteAnnouncement({ paused = false }: { paused?: boolean }) {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (paused) {
      setOpen(false)
      return
    }
    let alive = true
    async function fetchAnnouncement() {
      try {
        const res = await fetch('/api/announcement', { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json().catch(() => null)) as { announcement?: unknown } | null
        const item = data?.announcement as Announcement | null | undefined
        if (!alive || !item || typeof item.updatedAt !== 'number') return
        setAnnouncement(item)
        let dismissed = false
        try {
          dismissed = localStorage.getItem(`${DISMISS_PREFIX}${item.updatedAt}`) === '1'
        } catch {
          dismissed = false
        }
        if (!dismissed) setOpen(true)
      } catch {
        // Network failure is not a reason to bother the reader.
      }
    }
    void fetchAnnouncement()
    const timer = window.setInterval(fetchAnnouncement, 30_000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [paused])

  if (paused || !announcement || !open) return null

  function dismiss() {
    try {
      localStorage.setItem(`${DISMISS_PREFIX}${announcement!.updatedAt}`, '1')
    } catch {
      // Private mode may throw; the popup still closes for this page view.
    }
    setOpen(false)
  }

  return (
    <div className="hc-ann-mask" onClick={dismiss}>
      <div
        className="hc-ann-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hc-ann-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="hc-ann-head">
          <span className="hc-ann-kicker">站点公告</span>
          <button type="button" className="hc-ann-close" onClick={dismiss} aria-label="关闭公告">
            ×
          </button>
        </header>
        <h2 id="hc-ann-title" className="hc-ann-title">{announcement.title}</h2>
        <p className="hc-ann-body">{announcement.body}</p>
        <footer className="hc-ann-foot">
          <time dateTime={new Date(announcement.updatedAt).toISOString()} suppressHydrationWarning>
            {new Date(announcement.updatedAt).toLocaleString()}
          </time>
          <button type="button" className="hc-button" onClick={dismiss}>
            知道了
          </button>
        </footer>
      </div>
    </div>
  )
}

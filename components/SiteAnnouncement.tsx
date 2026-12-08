'use client'

import { useEffect, useRef, useState } from 'react'

interface Announcement {
  id: string
  title: string
  body: string
  updatedAt: number
}

const DISMISS_PREFIX = 'hicomu-announcement-dismissed:'
const RESTART_COUNTDOWN_SECONDS = 10

/**
 * Site-wide announcement popup + default 10s restart countdown notice.
 * Lives inside the shell's `--hc-*` variables, so the card follows the current
 * community theme (and personal dark mode) without its own palette.
 */
export function SiteAnnouncement({ paused = false }: { paused?: boolean }) {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null)
  const [open, setOpen] = useState(false)
  const [restartCountdown, setRestartCountdown] = useState<number | null>(null)
  const initialBootIdRef = useRef<string | null>(null)
  const restartNotifiedBootRef = useRef<string | null>(null)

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
        const data = (await res.json().catch(() => null)) as {
          announcement?: unknown
          bootId?: unknown
        } | null
        if (!alive) return

        if (typeof data?.bootId === 'string' && data.bootId) {
          if (!initialBootIdRef.current) {
            initialBootIdRef.current = data.bootId
          } else if (
            data.bootId !== initialBootIdRef.current &&
            restartNotifiedBootRef.current !== data.bootId
          ) {
            restartNotifiedBootRef.current = data.bootId
            setRestartCountdown(RESTART_COUNTDOWN_SECONDS)
            return
          }
        }

        const item = data?.announcement as Announcement | null | undefined
        if (!item || typeof item.updatedAt !== 'number') return
        setAnnouncement(item)
        let dismissed = false
        try {
          dismissed = localStorage.getItem(`${DISMISS_PREFIX}${item.updatedAt}`) === '1'
        } catch {
          dismissed = false
        }
        if (!dismissed) setOpen(true)
      } catch {
        // Network failure during a brief restart is expected; next poll will detect the new bootId.
      }
    }
    void fetchAnnouncement()
    const timer = window.setInterval(fetchAnnouncement, 10_000)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void fetchAnnouncement()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [paused])

  useEffect(() => {
    if (restartCountdown === null) return
    if (restartCountdown <= 0) {
      window.location.reload()
      return
    }
    const timer = window.setTimeout(() => {
      setRestartCountdown((prev) => (prev === null ? null : prev - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [restartCountdown])

  if (paused) return null

  if (restartCountdown !== null) {
    function dismissRestart() {
      if (restartNotifiedBootRef.current) {
        initialBootIdRef.current = restartNotifiedBootRef.current
      }
      setRestartCountdown(null)
    }

    return (
      <div className="hc-ann-mask" onClick={dismissRestart}>
        <div
          className="hc-ann-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hc-ann-restart-title"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="hc-ann-head">
            <span className="hc-ann-kicker">站点公告 · 重启提醒</span>
            <button type="button" className="hc-ann-close" onClick={dismissRestart} aria-label="关闭提醒">
              ×
            </button>
          </header>
          <h2 id="hc-ann-restart-title" className="hc-ann-title">
            站点服务已重启
          </h2>
          <p className="hc-ann-body">
            站点刚刚完成重启更新，为确保页面与功能正常使用，将在 {restartCountdown} 秒后自动刷新页面。
          </p>
          <footer className="hc-ann-foot">
            <button type="button" className="hc-text-button" onClick={dismissRestart}>
              稍后手动刷新
            </button>
            <button type="button" className="hc-button" onClick={() => window.location.reload()}>
              立即刷新 ({restartCountdown}s)
            </button>
          </footer>
        </div>
      </div>
    )
  }

  if (!announcement || !open) return null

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

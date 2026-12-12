'use client'

import { useEffect, useRef, useState } from 'react'

interface Announcement {
  id: string
  title: string
  body: string
  updatedAt: number
}

const DISMISS_PREFIX = 'hicomu-announcement-dismissed:'
const RESTART_RELOAD_SECONDS = 10

/**
 * Site-wide announcement popup + default 10s deploy/restart countdown notice.
 * Lives inside the shell's `--hc-*` variables, so the card follows the current
 * community theme (and personal dark mode) without its own palette.
 */
export function SiteAnnouncement({ paused = false }: { paused?: boolean }) {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null)
  const [open, setOpen] = useState(false)
  const [preRestartSeconds, setPreRestartSeconds] = useState<number | null>(null)
  const [preRestartDismissed, setPreRestartDismissed] = useState(false)
  const [reloadCountdown, setReloadCountdown] = useState<number | null>(null)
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
          restartInSeconds?: unknown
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
            setPreRestartSeconds(null)
            setPreRestartDismissed(false)
            setReloadCountdown(RESTART_RELOAD_SECONDS)
            return
          }
        }

        if (typeof data?.restartInSeconds === 'number') {
          setPreRestartSeconds(data.restartInSeconds)
        } else {
          setPreRestartSeconds(null)
          setPreRestartDismissed(false)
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
    const timer = window.setInterval(fetchAnnouncement, 3_000)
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
    if (preRestartSeconds === null || preRestartSeconds <= 0) return
    const timer = window.setTimeout(() => {
      setPreRestartSeconds((prev) => (prev === null || prev <= 0 ? prev : prev - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [preRestartSeconds])

  useEffect(() => {
    if (reloadCountdown === null) return
    if (reloadCountdown <= 0) {
      window.location.reload()
      return
    }
    const timer = window.setTimeout(() => {
      setReloadCountdown((prev) => (prev === null ? null : prev - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [reloadCountdown])

  if (paused) return null

  if (preRestartSeconds !== null && !preRestartDismissed) {
    return (
      <div className="hc-ann-mask" onClick={() => setPreRestartDismissed(true)}>
        <div
          className="hc-ann-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hc-ann-pre-restart-title"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="hc-ann-head">
            <span className="hc-ann-kicker">站点公告 · 即将重启</span>
            <button
              type="button"
              className="hc-ann-close"
              onClick={() => setPreRestartDismissed(true)}
              aria-label="关闭提醒"
            >
              ×
            </button>
          </header>
          <h2 id="hc-ann-pre-restart-title" className="hc-ann-title">
            {preRestartSeconds > 0 ? `站点将在 ${preRestartSeconds} 秒后重启更新` : '站点正在重启更新…'}
          </h2>
          <p className="hc-ann-body">
            {preRestartSeconds > 0
              ? `系统即将执行更新部署（倒计时 ${preRestartSeconds} 秒），请及时保存正在编辑的内容。`
              : '站点正在重新启动，完成后将自动提示刷新页面。'}
          </p>
          <footer className="hc-ann-foot">
            <span className="hc-hint" style={{ margin: 0 }}>
              {preRestartSeconds > 0 ? `倒计时 ${preRestartSeconds}s` : '重启中'}
            </span>
            <button type="button" className="hc-button" onClick={() => setPreRestartDismissed(true)}>
              知道了
            </button>
          </footer>
        </div>
      </div>
    )
  }

  if (reloadCountdown !== null) {
    function dismissRestart() {
      if (restartNotifiedBootRef.current) {
        initialBootIdRef.current = restartNotifiedBootRef.current
      }
      setReloadCountdown(null)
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
            <span className="hc-ann-kicker">站点公告 · 重启完成</span>
            <button type="button" className="hc-ann-close" onClick={dismissRestart} aria-label="关闭提醒">
              ×
            </button>
          </header>
          <h2 id="hc-ann-restart-title" className="hc-ann-title">
            站点服务已重启
          </h2>
          <p className="hc-ann-body">
            站点刚刚完成重启更新，为确保页面与功能正常使用，将在 {reloadCountdown} 秒后自动刷新页面。
          </p>
          <footer className="hc-ann-foot">
            <button type="button" className="hc-text-button" onClick={dismissRestart}>
              稍后手动刷新
            </button>
            <button type="button" className="hc-button" onClick={() => window.location.reload()}>
              立即刷新 ({reloadCountdown}s)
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

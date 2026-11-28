'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

type Conversation = {
  kind: 'dm' | 'group'
  id: string
  title: string
  lastBody: string
  lastFrom: string
  lastAt: number
  unread: number
  muted: boolean
  threadId?: string
  slug?: string
  /** Display name of the last speaker, when the inbox could resolve one. */
  lastFromName?: string
}

/** How long a banner lingers before sliding away on its own. */
const VISIBLE_MS = 5000
/** Poll cadence. Matched to the in-conversation poll so the app feels coherent. */
const POLL_MS = 3000
/** Do not stack banners; one at a time, newest wins. */
const MAX_QUEUE = 1

/**
 * The top banner: when a message arrives anywhere, a strip slides down from the top of
 * the page showing who said what, and tapping it jumps to that conversation.
 *
 * Muted conversations are filtered out here, on the client, because muting is a
 * per-user preference — the server sends every conversation and this decides what is
 * worth interrupting someone for.
 *
 * It polls `/api/inbox` rather than opening an SSE stream: the data is small, polling
 * survives proxies that would buffer a stream, and the app already polls conversations
 * at the same cadence. If this ever needs to be instant, swapping the transport is a
 * change to this file alone.
 */
export function MessageBanner({ currentUserId }: { currentUserId: string }) {
  const router = useRouter()
  const [shown, setShown] = useState<Conversation | null>(null)
  // Remember the newest timestamp already announced, so a poll that returns the same
  // conversation twice does not re-announce it.
  const seenAt = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let cancelled = false

    async function poll() {
      // A hidden tab should not pop banners nobody is looking at; when it comes back the
      // first poll catches up.
      if (document.visibilityState === 'hidden') return
      try {
        const res = await fetch('/api/inbox')
        if (!res.ok || cancelled) return
        const data = (await res.json()) as { conversations?: Conversation[] }
        const list = data.conversations ?? []
        const candidates = list.filter(
          (item) => !item.muted && item.unread > 0 && item.lastAt > seenAt.current,
        )
        if (candidates.length === 0) return
        const newest = candidates.reduce((a, b) => (b.lastAt > a.lastAt ? b : a))
        // My own message in another tab is not worth interrupting me for.
        if (newest.lastFrom === currentUserId) {
          seenAt.current = newest.lastAt
          return
        }
        seenAt.current = newest.lastAt
        setShown(newest)
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => setShown(null), VISIBLE_MS)
      } catch {
        // Offline or a transient failure: the next tick retries.
      }
    }

    void poll()
    const interval = setInterval(poll, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      cancelled = true
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [currentUserId])

  if (!shown) return null

  const href =
    shown.kind === 'dm' && shown.threadId
      ? `/messages/${shown.threadId}`
      : shown.slug
        ? `/c/${shown.slug}/chat`
        : '/messages'

  const preview = shown.lastBody.length > 60 ? `${shown.lastBody.slice(0, 60)}…` : shown.lastBody
  // Show the speaker's DISPLAY name, never the raw username — same rule as everywhere
  // else a person is named in this app.
  const speaker = shown.lastFromName ?? shown.lastFrom

  // HC's banner shape: a floating card, not a full-width strip — main area and the close
  // button are SIBLING buttons, because a <button> cannot nest another one (the tap
  // would bubble to the outer element and the dismiss would always trigger the jump).
  return (
    <div className="hc-banner" role="status" aria-live="polite">
      <button
        type="button"
        className="hc-banner-main"
        onClick={() => {
          setShown(null)
          router.push(href)
          router.refresh()
        }}
      >
        <span className="hc-banner-avatar" aria-hidden="true">
          {shown.title.slice(0, 1).toUpperCase()}
        </span>
        <span className="hc-banner-body">
          <span className="hc-banner-title">{shown.kind === 'group' ? `# ${shown.title}` : shown.title}</span>
          <span className="hc-banner-preview">
            {shown.kind === 'group' && speaker ? `${speaker}：` : ''}
            {preview}
          </span>
        </span>
      </button>
      <button type="button" className="hc-banner-close" aria-label="忽略这条提醒" onClick={() => setShown(null)}>
        ×
      </button>
    </div>
  )
}

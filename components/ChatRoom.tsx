'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { DMMessage } from '@/lib/types'

// Modest refresh cadence: fast enough to feel alive, cheap enough for a file-backed store.
const POLL_MS = 3000

/** Same body cap as `lib/chat.ts`; the server remains the authority. */
const MAX_BODY = 4000

async function loadChat(communityId: string): Promise<DMMessage[] | null> {
  try {
    const res = await fetch(`/api/communities/${communityId}/chat`)
    if (!res.ok) return null
    const data = (await res.json()) as { messages?: DMMessage[] }
    return Array.isArray(data.messages) ? data.messages : null
  } catch {
    return null
  }
}

/** The API answers `{error, message}`; `message` is already user-facing Chinese. */
async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
  } catch {
    // Non-JSON body (proxy page, dropped connection) — keep the fallback.
  }
  return fallback
}

export function ChatRoom({
  communityId,
  initial,
  currentUser,
}: {
  communityId: string
  initial: DMMessage[]
  currentUser: string
}) {
  const [messages, setMessages] = useState<DMMessage[]>(initial)
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef<HTMLDivElement | null>(null)

  // Poll. Gated twice: the interval callback bails while the tab is hidden, and the
  // `visibilitychange` listener refreshes once (then the interval resumes) when it shows.
  // Cleanup clears the interval and the listener — on unmount and on communityId change.
  useEffect(() => {
    let cancelled = false
    let seq = 0

    async function refresh() {
      if (document.visibilityState === 'hidden') return
      const mine = ++seq
      const next = await loadChat(communityId)
      // Ignore a response that lost the race to a newer poll, or arrived after unmount.
      if (!next || cancelled || mine !== seq) return
      setMessages(next)
    }

    const timer = window.setInterval(refresh, POLL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [communityId])

  // Newest at the bottom: jump there on first paint and whenever the tail changes.
  // Only the message list scrolls (the page itself does not), so touching its
  // `scrollTop` cannot drag the whole window around.
  const lastId = messages.length > 0 ? messages[messages.length - 1].id : ''
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [lastId])

  async function send(event: FormEvent) {
    event.preventDefault()
    if (sending || !body.trim()) return
    setError('')
    setSending(true)
    try {
      const res = await fetch(`/api/communities/${communityId}/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body }),
      })
      if (!res.ok) {
        // Keep the typed text so the user can retry without retyping.
        setError(await errorText(res, '发送失败，请稍后再试'))
        return
      }
      setBody('')
      const next = await loadChat(communityId)
      if (next) setMessages(next)
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="hc-chat">
      <div className="hc-messages" ref={listRef}>
        {messages.length === 0 ? (
          <p className="hc-empty-line">还没有人发言，来说第一句吧。</p>
        ) : null}
        {messages.map((message) => (
          <div
            key={message.id}
            className={message.from === currentUser ? 'hc-message hc-message-mine' : 'hc-message'}
          >
            <span className="hc-message-from">{message.from}</span>
            {/* React text node only — user text is never interpreted as HTML. */}
            <p>{message.body}</p>
          </div>
        ))}
      </div>
      <div className="hc-chat-composer">
        <form className="hc-chat-composer-row" onSubmit={send}>
          <input
            className="hc-input"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="发消息…"
            aria-label="消息内容"
            maxLength={MAX_BODY}
          />
          <button className="hc-button" type="submit" disabled={sending || !body.trim()}>
            {sending ? '发送中…' : '发送'}
          </button>
        </form>
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  )
}

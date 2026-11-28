'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { DMMessage, MessageRef } from '@/lib/types'
import { ForwardSheet } from './ForwardSheet'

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

/** Snapshot a message for quoting. The excerpt is clamped server-side too. */
function toQuote(message: DMMessage): MessageRef {
  const excerpt = message.body.replace(/\s+/g, ' ').trim().slice(0, 120)
  return { id: message.id, author: message.from, excerpt }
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
  const [quoting, setQuoting] = useState<DMMessage | null>(null)
  const [forwarding, setForwarding] = useState<DMMessage | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const refresh = useCallback(async () => {
    if (document.visibilityState === 'hidden') return
    const next = await loadChat(communityId)
    if (next) setMessages(next)
  }, [communityId])

  useEffect(() => {
    let cancelled = false
    let seq = 0

    async function tick() {
      if (cancelled) return
      const mine = ++seq
      const next = await loadChat(communityId)
      if (!next || cancelled || mine !== seq) return
      setMessages(next)
    }

    const timer = window.setInterval(tick, POLL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void tick()
    }
    document.addEventListener('visibilitychange', onVisibility)
    // Entering the room counts as reading it.
    void fetch(`/api/communities/${communityId}/chat`, { method: 'PATCH' }).catch(() => {})
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [communityId])

  // Newest at the bottom: jump there on first paint and whenever the tail changes.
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
      const payload: { body: string; quote?: MessageRef } = { body }
      if (quoting) payload.quote = toQuote(quoting)
      const res = await fetch(`/api/communities/${communityId}/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        setError(await errorText(res, '发送失败，请稍后再试'))
        return
      }
      setBody('')
      setQuoting(null)
      await refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="hc-chat">
      <div className="hc-messages" ref={listRef}>
        {messages.length === 0 ? <p className="hc-empty-line">还没有人发言，来说第一句吧。</p> : null}
        {messages.map((message) => {
          const mine = message.from === currentUser
          const mentionedMe = message.mentions?.includes(currentUser)
          return (
            <div
              key={message.id}
              className={[
                'hc-message',
                mine ? 'hc-message-mine' : '',
                mentionedMe && !mine ? 'hc-message-mention' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {message.quote ? (
                <div className="hc-message-quote">
                  <span className="hc-message-quote-author">{message.quote.author}</span>
                  <span className="hc-message-quote-text">{message.quote.excerpt}</span>
                </div>
              ) : null}
              <span className="hc-message-from">{message.from}</span>
              {/* React text node only — user text is never interpreted as HTML. */}
              <p>{message.body}</p>
              <div className="hc-message-actions">
                <button type="button" onClick={() => setQuoting(message)}>
                  引用
                </button>
                <button type="button" onClick={() => setForwarding(message)}>
                  转发
                </button>
              </div>
            </div>
          )
        })}
      </div>
      <div className="hc-chat-composer">
        {quoting ? (
          <div className="hc-quote-bar">
            <span className="hc-quote-bar-text">
              引用 <b>{quoting.from}</b>：{quoting.body.slice(0, 40)}
              {quoting.body.length > 40 ? '…' : ''}
            </span>
            <button type="button" className="hc-quote-bar-close" aria-label="取消引用" onClick={() => setQuoting(null)}>
              ×
            </button>
          </div>
        ) : null}
        <form className="hc-chat-composer-row" onSubmit={send}>
          <input
            className="hc-input"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="发消息…（@ 可提醒成员）"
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
      {forwarding ? (
        <ForwardSheet
          text={forwarding.body}
          from={forwarding.from}
          onClose={() => setForwarding(null)}
        />
      ) : null}
    </section>
  )
}

'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { DMMessage, MessageRef } from '@/lib/types'
import { ForwardSheet } from './ForwardSheet'
import { MessageMenu, useLongPress } from './MessageActions'

const POLL_MS = 3000
const MAX_BODY = 4000

async function loadThread(threadId: string): Promise<DMMessage[] | null> {
  try {
    const res = await fetch(`/api/dm/${threadId}`)
    if (!res.ok) return null
    const data = (await res.json()) as { messages?: DMMessage[] }
    return Array.isArray(data.messages) ? data.messages : null
  } catch {
    return null
  }
}

async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
  } catch {
    // Non-JSON body — keep the fallback.
  }
  return fallback
}

function toQuote(message: DMMessage): MessageRef {
  return {
    id: message.id,
    author: message.from,
    excerpt: message.body.replace(/\s+/g, ' ').trim().slice(0, 120),
  }
}

export function DMChat({
  threadId,
  initial,
  currentUser,
}: {
  threadId: string
  initial: DMMessage[]
  currentUser: string
}) {
  const [messages, setMessages] = useState<DMMessage[]>(initial)
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [quoting, setQuoting] = useState<DMMessage | null>(null)
  const [forwarding, setForwarding] = useState<DMMessage | null>(null)
  const [menu, setMenu] = useState<{ message: DMMessage; point: { x: number; y: number } } | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  // Same visibility-gated polling as the group chat; the thread id in the deps means a
  // route change to another conversation restarts the timer instead of leaking it.
  useEffect(() => {
    let cancelled = false
    let seq = 0

    async function refresh() {
      if (document.visibilityState === 'hidden') return
      const mine = ++seq
      const next = await loadThread(threadId)
      if (!next || cancelled || mine !== seq) return
      setMessages(next)
    }

    const timer = window.setInterval(refresh, POLL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    // Opening the thread counts as reading it.
    void fetch(`/api/dm/${threadId}`, { method: 'PATCH' }).catch(() => {})
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [threadId])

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
      const res = await fetch(`/api/dm/${threadId}`, {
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
      const next = await loadThread(threadId)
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
        {messages.length === 0 ? <p className="hc-empty-line">还没有消息，打个招呼吧。</p> : null}
        {messages.map((message) => (
          <DMBubble
            key={message.id}
            message={message}
            mine={message.from === currentUser}
            onOpenMenu={(point) => setMenu({ message, point })}
          />
        ))}
      </div>
      <div className="hc-chat-composer">
        {quoting ? (
          <div className="hc-quote-bar">
            <span className="hc-quote-bar-text">
              引用 <b>{quoting.from}</b>：{quoting.body.slice(0, 40)}
              {quoting.body.length > 40 ? '…' : ''}
            </span>
            <button
              type="button"
              className="hc-quote-bar-close"
              aria-label="取消引用"
              onClick={() => setQuoting(null)}
            >
              ×
            </button>
          </div>
        ) : null}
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
      {forwarding ? (
        <ForwardSheet text={forwarding.body} from={forwarding.from} onClose={() => setForwarding(null)} />
      ) : null}
      {menu ? (
        <MessageMenu
          point={menu.point}
          onClose={() => setMenu(null)}
          actions={[
            { label: '引用', onSelect: () => setQuoting(menu.message) },
            { label: '转发', onSelect: () => setForwarding(menu.message) },
          ]}
        />
      ) : null}
    </section>
  )
}

function DMBubble({
  message,
  mine,
  onOpenMenu,
}: {
  message: DMMessage
  mine: boolean
  onOpenMenu: (point: { x: number; y: number }) => void
}) {
  const longPress = useLongPress(onOpenMenu)
  return (
    <div className={mine ? 'hc-message hc-message-mine' : 'hc-message'} {...longPress}>
      {message.quote ? (
        <div className="hc-message-quote">
          <span className="hc-message-quote-author">{message.quote.author}</span>
          <span className="hc-message-quote-text">{message.quote.excerpt}</span>
        </div>
      ) : null}
      <span className="hc-message-from">{message.from}</span>
      <p>{message.body}</p>
    </div>
  )
}

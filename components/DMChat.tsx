'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { DMMessage, MessageRef } from '@/lib/types'
import { ForwardSheet } from './ForwardSheet'
import { MessageMenu, useLongPress } from './MessageActions'
import { useAutoGrow } from './useAutoGrow'
import { JumpBar, type JumpData } from './JumpBar'
import { useChatPosition } from './useChatPosition'
import { displayBody } from '@/lib/mentions-display'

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

function toQuote(message: DMMessage, authorName: string): MessageRef {
  return {
    id: message.id,
    author: authorName,
    excerpt: message.body.replace(/\s+/g, ' ').trim().slice(0, 120),
  }
}

export function DMChat({
  threadId,
  initial,
  currentUser,
  selfName,
  peerName,
  peerUsername,
}: {
  threadId: string
  initial: DMMessage[]
  currentUser: string
  /** Display names for both sides — the message store keeps identities, not labels. */
  selfName: string
  peerName: string
  peerUsername: string
}) {
  // Identity -> display name. The viewer and the peer are the only people in a DM, so a
  // two-entry map is the whole truth — no per-message user lookups on the client.
  const nameOf = (username: string) =>
    username === currentUser ? selfName : username === peerUsername ? peerName : username
  const [messages, setMessages] = useState<DMMessage[]>(initial)
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [quoting, setQuoting] = useState<DMMessage | null>(null)
  const [forwarding, setForwarding] = useState<DMMessage | null>(null)
  const [menu, setMenu] = useState<{ message: DMMessage; point: { x: number; y: number } } | null>(null)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  useAutoGrow(inputRef, body)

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
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [threadId])


  const markUpTo = useCallback(
    async (messageId: string) => {
      try {
        await fetch(`/api/dm/${threadId}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ upTo: messageId }),
          // Survives a page unload: leaving the conversation fires this on the way out.
          keepalive: true,
        })
      } catch {
        // Offline: the next visit can still position itself.
      }
    },
    [threadId],
  )
  const { listRef, jumps, follow, markAllRead } = useChatPosition({ messages, currentUser, markUpTo })
  const jumpsAsData: JumpData[] = jumps.map((j) => ({ where: j.where, kind: j.kind, label: j.label, messageId: j.messageId }))

  // Leaving the conversation marks what was on screen as read, so the list outside does
  // not keep showing a badge for messages the user has already been through.
  //
  // Held in a ref because `markAllRead` is recreated whenever a message arrives; an
  // empty-dep effect would capture the FIRST version and mark the wrong (stale) point.
  const markAllReadRef = useRef(markAllRead)
  markAllReadRef.current = markAllRead
  useEffect(() => {
    // `pagehide` fires for real unloads (including the tab being closed), where a
    // component unmount may never get a chance to run.
    const onHide = () => markAllReadRef.current()
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
      markAllReadRef.current()
    }
  }, [])

  async function send(event: FormEvent) {
    event.preventDefault()
    if (sending || !body.trim()) return
    setError('')
    setSending(true)
    try {
      const payload: { body: string; quote?: MessageRef } = { body }
      if (quoting) payload.quote = toQuote(quoting, nameOf(quoting.from))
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
            nameOf={nameOf}
            onOpenMenu={(point) => setMenu({ message, point })}
          />
        ))}
      </div>
      <div className="hc-chat-composer">
        <JumpBar data={jumpsAsData} onJump={follow} />
        {quoting ? (
          <div className="hc-quote-bar">
            <span className="hc-quote-bar-text">
              引用 <b>{nameOf(quoting.from)}</b>：{quoting.body.slice(0, 40)}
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
          <textarea
            ref={inputRef}
            className="hc-input hc-composer-input"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onKeyDown={(event) => {
              // Enter sends, Shift+Enter makes a newline. isComposing guards the CJK
              // IME, where Enter confirms a candidate rather than finishing the line.
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void send(event)
              }
            }}
            placeholder="发消息…（Shift+回车 换行）"
            aria-label="消息内容"
            maxLength={MAX_BODY}
            rows={1}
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
          exclude={{ kind: 'dm', id: threadId }}
          onClose={() => setForwarding(null)}
        />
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
  nameOf,
  onOpenMenu,
}: {
  message: DMMessage
  mine: boolean
  nameOf: (username: string) => string
  onOpenMenu: (point: { x: number; y: number }) => void
}) {
  const longPress = useLongPress(onOpenMenu)
  return (
    <div data-message-id={message.id} className={mine ? 'hc-message hc-message-mine' : 'hc-message'} {...longPress}>
      {message.quote ? (
        <div className="hc-message-quote">
          <span className="hc-message-quote-author">{nameOf(message.quote.author)}</span>
          <span className="hc-message-quote-text">{message.quote.excerpt}</span>
        </div>
      ) : null}
      <span className="hc-message-from">{nameOf(message.from)}</span>
      <p>{displayBody(message, nameOf)}</p>
    </div>
  )
}

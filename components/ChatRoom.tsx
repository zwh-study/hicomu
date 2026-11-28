'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { DMMessage, MessageRef } from '@/lib/types'
import { ForwardSheet } from './ForwardSheet'
import { MentionPicker, mentionCandidates, mentionStateAt, type MentionState } from './MentionPicker'
import { MessageMenu, useLongPress, type MessageAction } from './MessageActions'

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
  members,
}: {
  communityId: string
  initial: DMMessage[]
  currentUser: string
  /** Usernames who can actually be mentioned — the server enforces the same rule. */
  members: string[]
}) {
  const [messages, setMessages] = useState<DMMessage[]>(initial)
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [quoting, setQuoting] = useState<DMMessage | null>(null)
  const [forwarding, setForwarding] = useState<DMMessage | null>(null)
  const [menu, setMenu] = useState<{ message: DMMessage; point: { x: number; y: number } } | null>(null)
  const [mention, setMention] = useState<MentionState | null>(null)
  const [mentionActive, setMentionActive] = useState(0)
  const listRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const candidates = mention ? mentionCandidates(members, mention.query) : []

  /** Re-read the caret and decide whether an @ panel should be open. */
  function syncMention() {
    const el = inputRef.current
    if (!el) return
    const state = mentionStateAt(el.value, el.selectionStart ?? el.value.length)
    setMention(state)
    if (!state) setMentionActive(0)
  }

  /** Replace the half-typed `@query` with the picked name and put the caret after it. */
  function pickMention(name: string) {
    const el = inputRef.current
    if (!el || !mention) return
    const caret = el.selectionStart ?? body.length
    const next = `${body.slice(0, mention.at)}@${name} ${body.slice(caret)}`
    setBody(next)
    setMention(null)
    requestAnimationFrame(() => {
      el.focus()
      const pos = mention.at + name.length + 2
      el.selectionStart = el.selectionEnd = pos
    })
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!mention || candidates.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setMentionActive((i) => (i + 1) % candidates.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setMentionActive((i) => (i - 1 + candidates.length) % candidates.length)
    } else if (event.key === 'Enter') {
      // Enter picks a candidate only while the panel is open; otherwise it sends.
      event.preventDefault()
      pickMention(candidates[mentionActive] ?? candidates[0])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setMention(null)
    }
  }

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
            <Bubble
              key={message.id}
              message={message}
              mine={mine}
              mentionedMe={Boolean(mentionedMe)}
              onOpenMenu={(point) => setMenu({ message, point })}
            />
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
        {mention ? (
          <MentionPicker
            names={candidates}
            active={mentionActive}
            onPick={pickMention}
            onHover={setMentionActive}
          />
        ) : null}
        <form className="hc-chat-composer-row" onSubmit={send}>
          <input
            ref={inputRef}
            className="hc-input"
            value={body}
            onChange={(event) => {
              setBody(event.target.value)
              // Read the caret on the next frame: React has not written the new value
              // into the DOM yet, so selectionStart would still describe the old text.
              requestAnimationFrame(syncMention)
            }}
            onKeyDown={onKeyDown}
            onClick={syncMention}
            onBlur={() => window.setTimeout(() => setMention(null), 120)}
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

/**
 * One message bubble. Long-press or right-click opens the action menu at the pointer.
 *
 * Kept a separate component so the per-message long-press handlers are not re-created
 * on every keystroke in the composer above.
 */
function Bubble({
  message,
  mine,
  mentionedMe,
  onOpenMenu,
}: {
  message: DMMessage
  mine: boolean
  mentionedMe: boolean
  onOpenMenu: (point: { x: number; y: number }) => void
}) {
  const longPress = useLongPress(onOpenMenu)
  return (
    <div
      className={['hc-message', mine ? 'hc-message-mine' : '', mentionedMe && !mine ? 'hc-message-mention' : '']
        .filter(Boolean)
        .join(' ')}
      {...longPress}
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
    </div>
  )
}

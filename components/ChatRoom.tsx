'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { DMMessage, MessageRef } from '@/lib/types'
import { ForwardSheet } from './ForwardSheet'
import { MentionPicker, mentionCandidates, mentionStateAt, type MentionState } from './MentionPicker'
import { MessageMenu, useLongPress, type MessageAction } from './MessageActions'
import { useAutoGrow } from './useAutoGrow'
import { JumpBar, type JumpData } from './JumpBar'
import { useChatPosition } from './useChatPosition'
import { displayBody } from '@/lib/mentions-display'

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
function toQuote(message: DMMessage, authorName: string): MessageRef {
  const excerpt = message.body.replace(/\s+/g, ' ').trim().slice(0, 120)
  return { id: message.id, author: authorName, excerpt }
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
  /**
   * Who can be mentioned — the server enforces the same membership rule. Names are
   * display names: the @ picker shows them, and inserting a mention still writes the
   * @username form the server matches on.
   */
  members: { username: string; name: string }[]
}) {
  const [messages, setMessages] = useState<DMMessage[]>(initial)
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [quoting, setQuoting] = useState<DMMessage | null>(null)
  const [forwarding, setForwarding] = useState<DMMessage | null>(null)
  const [menu, setMenu] = useState<{ message: DMMessage; point: { x: number; y: number } } | null>(null)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const [mention, setMention] = useState<MentionState | null>(null)
  const [mentionActive, setMentionActive] = useState(0)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  useAutoGrow(inputRef, body)

  // You cannot @ yourself — a self-mention notifies nobody and just makes the picker
  // feel broken. The server would still accept it, so filter it here.
  const mentionable = members.filter((member) => member.username !== currentUser)
  const candidates = mention ? mentionCandidates(mentionable, mention.query) : []
  /** Display name for attribution; falls back to the username we were given. */
  const nameOf = useCallback(
    (username: string) => members.find((member) => member.username === username)?.name ?? username,
    [members],
  )

  /** Re-read the caret and decide whether an @ panel should be open. */
  function syncMention() {
    const el = inputRef.current
    if (!el) return
    const state = mentionStateAt(el.value, el.selectionStart ?? el.value.length)
    setMention(state)
    if (!state) setMentionActive(0)
  }

  /**
   * Replace the half-typed `@query` with the picked person.
   *
   * The picker shows display names, but what lands in the text is the @username form —
   * that is what the server matches mentions against. `@显示名` would look friendlier
   * and never notify anyone.
   */
  function pickMention(person: { username: string; name: string }) {
    const el = inputRef.current
    if (!el || !mention) return
    const caret = el.selectionStart ?? body.length
    const next = `${body.slice(0, mention.at)}@${person.username} ${body.slice(caret)}`
    setBody(next)
    setMention(null)
    requestAnimationFrame(() => {
      el.focus()
      const pos = mention.at + person.username.length + 2
      el.selectionStart = el.selectionEnd = pos
    })
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // The @ panel is open: arrows move, Enter picks, Escape closes.
    if (mention && candidates.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setMentionActive((i) => (i + 1) % candidates.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setMentionActive((i) => (i - 1 + candidates.length) % candidates.length)
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        pickMention(candidates[mentionActive] ?? candidates[0])
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setMention(null)
        return
      }
    }
    // Otherwise Enter sends, Shift+Enter makes a newline. isComposing guards the CJK
    // IME, where Enter confirms a candidate rather than finishing the line.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send(event as unknown as FormEvent)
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
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [communityId])


  const markUpTo = useCallback(
    async (messageId: string) => {
      try {
        await fetch(`/api/communities/${communityId}/chat`, {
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
    [communityId],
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
              nameOf={nameOf}
            />
          )
        })}
      </div>
      <div className="hc-chat-composer">
        <JumpBar data={jumpsAsData} onJump={follow} />
        {quoting ? (
          <div className="hc-quote-bar">
            <span className="hc-quote-bar-text">
              引用 <b>{nameOf(quoting.from)}</b>：{quoting.body.slice(0, 40)}
              {quoting.body.length > 40 ? '…' : ''}
            </span>
            <button type="button" className="hc-quote-bar-close" aria-label="取消引用" onClick={() => setQuoting(null)}>
              ×
            </button>
          </div>
        ) : null}
        {mention ? (
          <MentionPicker
            people={candidates}
            active={mentionActive}
            onPick={pickMention}
            onHover={setMentionActive}
          />
        ) : null}
        <form className="hc-chat-composer-row" onSubmit={send}>
          <textarea
            ref={inputRef}
            className="hc-input hc-composer-input"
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
          exclude={{ kind: 'group', id: communityId }}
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
  nameOf,
}: {
  message: DMMessage
  mine: boolean
  mentionedMe: boolean
  onOpenMenu: (point: { x: number; y: number }) => void
  nameOf: (username: string) => string
}) {
  const longPress = useLongPress(onOpenMenu)
  return (
    <div
      data-message-id={message.id}
      className={['hc-message', mine ? 'hc-message-mine' : '', mentionedMe && !mine ? 'hc-message-mention' : '']
        .filter(Boolean)
        .join(' ')}
      {...longPress}
    >
      {message.quote ? (
        <div className="hc-message-quote">
          <span className="hc-message-quote-author">{nameOf(message.quote.author)}</span>
          <span className="hc-message-quote-text">{message.quote.excerpt}</span>
        </div>
      ) : null}
      <span className="hc-message-from">{nameOf(message.from)}</span>
      {/* React text node only — user text is never interpreted as HTML. */}
      <p>{displayBody(message, nameOf)}</p>
    </div>
  )
}

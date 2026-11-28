'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { DMMessage } from '@/lib/types'

export type ChatNoticeData = {
  /** What kind of catch-up this is, shown as the first line. */
  kind: 'unread' | 'mention'
  title: string
  text: string
  /** Message id to scroll to; absent means "just show the notice". */
  messageId?: string
}

/** How long the mini banner lingers. */
const VISIBLE_MS = 4000

/**
 * The small strip that floats above the composer when you OPEN a conversation with a
 * backlog: who you missed, what they said, and (for group chat) which messages @-mention
 * you. Tapping one jumps to that message; it disappears on its own.
 *
 * Deliberately different from the global top banner (MessageBanner): that one announces
 * messages arriving on OTHER pages; this one catches you up when you ARRIVE here.
 */
export function ChatNotice({
  notices,
  onGone,
}: {
  notices: ChatNoticeData[]
  /** Clears the notice that was shown, so it never comes back this visit. */
  onGone: (notice: ChatNoticeData) => void
}) {
  const router = useRouter()
  const [shown, setShown] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const current = notices[shown]

  useEffect(() => {
    if (!current) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setShown((n) => n + 1), VISIBLE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [current])

  if (!current) return null

  return (
    <button
      type="button"
      className={current.kind === 'mention' ? 'hc-chat-notice hc-chat-mention' : 'hc-chat-notice'}
      role="status"
      aria-live="polite"
      onClick={() => {
        onGone(current)
        setShown((n) => n + 1)
        router.refresh()
      }}
    >
      <span className="hc-chat-notice-tag">{current.kind === 'mention' ? '@了你' : '未读'}</span>
      <span className="hc-chat-notice-body">
        <b>{current.title}</b>
        {current.text}
      </span>
      <span className="hc-chat-notice-close" aria-hidden="true">
        ›
      </span>
    </button>
  )
}

/** Derive catch-up notices from the messages that arrived before this visit. */
export function noticesFromMessages(
  messages: DMMessage[],
  currentUser: string,
  nameOf: (username: string) => string,
): ChatNoticeData[] {
  // Everything from other people, newest first — the badge count the user saw outside
  // corresponds to the tail of this list.
  const fromOthers = messages.filter((m) => m.from !== currentUser)
  const notices: ChatNoticeData[] = []
  for (const message of fromOthers.slice(-5).reverse()) {
    const isMention = message.mentions?.includes(currentUser)
    notices.push({
      kind: isMention ? 'mention' : 'unread',
      title: nameOf(message.from),
      text: message.body.slice(0, 50) + (message.body.length > 50 ? '…' : ''),
      messageId: message.id,
    })
  }
  return notices
}

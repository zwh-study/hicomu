'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { DMMessage } from '@/lib/types'

export type UnreadJump = {
  where: 'above' | 'below'
  kind: 'unread' | 'mention'
  messageId: string
  label: string
}

/**
 * Reading position and unread semantics for a conversation.
 *
 * The rules the user settled on:
 *   · Entering a conversation jumps ONCE to the first unread (or the first @ if one is
 *     older), and marks everything up to there read in ONE action.
 *   · While reading history, someone else's new message must NOT yank you to the bottom.
 *     A small chip offers the jump instead.
 *   · The chip says how many messages are below, and if one of them @-mentions you it
 *     goes there first, then still shows the remaining count.
 *   · A @ above the initial position likewise wins over plain unread on entry.
 *
 * Everything is keyed off message id, never "now", so a mark made before a message
 * arrives cannot accidentally swallow that later message.
 */
export function useChatPosition({
  messages,
  currentUser,
  markUpTo,
}: {
  messages: DMMessage[]
  currentUser: string
  /** POST the "I read up to here" mark; one call, not one per message. */
  markUpTo: (messageId: string) => Promise<void>
}) {
  const listRef = useRef<HTMLDivElement | null>(null)
  const [jumps, setJumps] = useState<UnreadJump[]>([])
  const initialised = useRef(false)
  const jumpMessageId = useRef<string | null>(null)

  /** Messages from other people, in sent order. */
  const others = messages.filter((message) => message.from !== currentUser)

  // --- entry: one and only one positioning ---
  useEffect(() => {
    if (initialised.current || others.length === 0) return
    initialised.current = true

    // Prefer the oldest @ that mentions me over plain unread.
    const mentions = others.filter((message) => message.mentions?.includes(currentUser))
    const target = mentions[0] ?? others[0]
    jumpMessageId.current = target.id

    const el = listRef.current?.querySelector(`[data-message-id="${target.id}"]`)
    el?.scrollIntoView({ block: mentions.length ? 'center' : 'end' })
    // ONE mark, deliberately. The chip counts what arrived AFTER this point.
    void markUpTo(target.id)
  }, [others, currentUser, markUpTo])

  // --- new arrivals after entry: keep the reading position, show a chip ---
  useEffect(() => {
    if (!initialised.current) return
    const list = listRef.current
    if (!list) return
    const before = jumpMessageId.current
    if (!before) return

    const index = messages.findIndex((message) => message.id === before)
    const tail = index >= 0 ? messages.slice(index + 1).filter((m) => m.from !== currentUser) : []
    if (tail.length === 0) {
      setJumps([])
      return
    }
    const mention = tail.find((message) => message.mentions?.includes(currentUser))
    setJumps([
      {
        where: 'below',
        kind: mention ? 'mention' : 'unread',
        messageId: mention?.id ?? tail[0].id,
        label: mention
          ? `@你 · 下方 ${tail.length} 条新消息`
          : `下方 ${tail.length} 条新消息`,
      },
    ])
  }, [messages, currentUser])

  /** Follow a chip: scroll, then a single mark covering everything up to that point. */
  const follow = useCallback(
    (messageId: string) => {
      const el = listRef.current?.querySelector(`[data-message-id="${messageId}"]`)
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      jumpMessageId.current = messageId
      setJumps([])
      void markUpTo(messageId)
    },
    [markUpTo],
  )

  /**
   * Mark everything currently loaded as read — used when leaving the conversation.
   *
   * Landing on the first unread is not the same as reading the room: the badge outside
   * should clear once you have actually been through it, otherwise you come back to a
   * list still shouting "28" at you.
   */
  const markAllRead = useCallback(() => {
    const last = messages[messages.length - 1]
    if (!last) return
    jumpMessageId.current = last.id
    void markUpTo(last.id)
  }, [messages, markUpTo])

  return { listRef, jumps, follow, markAllRead }
}

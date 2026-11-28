'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { DMMessage } from '@/lib/types'
import {
  chooseEntryTarget,
  computeJumps,
  NEAR_BOTTOM_PX,
  STICK_TO_BOTTOM_PX,
  type UnreadJump,
} from '@/lib/chat-position'

export type { UnreadJump }

type Align = 'start' | 'center' | 'end'

function distanceToBottom(el: HTMLElement): number {
  return el.scrollHeight - el.scrollTop - el.clientHeight
}

/** Two frames: the first commits layout, the second lets wrapping/fonts settle. */
function afterLayout(callback: () => void): void {
  if (typeof window === 'undefined') return
  window.requestAnimationFrame(() => window.requestAnimationFrame(callback))
}

/**
 * Reading position and unread semantics for a conversation.
 *
 * Rules (settled with the user):
 *   · Entering lands ONCE on the first unread (or the earliest @ inside the unread
 *     window) and marks up to it in a single write. If nothing is unread, open at the
 *     newest message.
 *   · Someone else's new message must NOT yank the view while history is being read.
 *     A chip offers the jump instead.
 *   · Scrolling to the bottom, sending a message, or tapping a chip all move the
 *     anchor; the chip's own dismissal suppresses the existing tail until something
 *     newer arrives.
 *   · Unread is always `ts > readAt` and `from !== me`; message ids, not wall-clock
 *     "now", decide where a mark lands.
 */
export function useChatPosition({
  messages,
  currentUser,
  initialReadAt,
  markUpTo,
}: {
  messages: DMMessage[]
  currentUser: string
  /** The server's read mark when this page rendered. 0 means "never read". */
  initialReadAt: number
  /** Persist the one-shot mark; resolves false when it could not be stored. */
  markUpTo: (messageId: string) => Promise<boolean>
}) {
  const listRef = useRef<HTMLDivElement | null>(null)

  /** The message the reader is considered to have reached (the chip boundary). */
  const [anchorId, setAnchorId] = useState<string | null>(null)
  /** Baseline for unread counts. Advanced only when the backlog is really finished. */
  const [readAt, setReadAt] = useState(initialReadAt)
  /** Messages the reader has actually been shown; skipped holes stay unread. */
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set())
  /** Newest message that existed when the below chip was tapped. */
  const [dismissedThrough, setDismissedThrough] = useState<{ id: string; ts: number } | null>(null)

  const entryDone = useRef(false)
  const markedThrough = useRef<string | null>(null)
  const prevLastId = useRef<string | null>(null)

  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const anchorRef = useRef(anchorId)
  anchorRef.current = anchorId
  const readAtRef = useRef(readAt)
  readAtRef.current = readAt

  const jumps = computeJumps({ messages, currentUser, readAt, anchorId, seenIds, dismissedThrough })

  const findMessageNode = useCallback((messageId: string): HTMLElement | null => {
    const list = listRef.current
    if (!list) return null
    // `dataset` comparison instead of a selector: message ids live in an attribute and
    // must not be pasted into a selector string.
    const nodes = list.querySelectorAll<HTMLElement>('[data-message-id]')
    for (const node of nodes) {
      if (node.dataset.messageId === messageId) return node
    }
    return null
  }, [])

  /**
   * Scroll to one message inside the list.
   *
   * `scrollIntoView` also scrolls every ancestor (including the document), which is how
   * a jump could move the whole page instead of just the message pane. Computing the
   * offset against the list itself keeps the scroll local and deterministic.
   */
  const scrollToMessage = useCallback(
    (messageId: string, align: Align, behavior: 'auto' | 'smooth' = 'smooth') => {
      const list = listRef.current
      const node = findMessageNode(messageId)
      if (!list || !node) return
      const listRect = list.getBoundingClientRect()
      const nodeRect = node.getBoundingClientRect()
      const nodeTop = nodeRect.top - listRect.top + list.scrollTop
      let top = nodeTop - 8
      if (align === 'center') top = nodeTop - (list.clientHeight - nodeRect.height) / 2
      else if (align === 'end') top = nodeTop + nodeRect.height - list.clientHeight + 8
      const max = Math.max(0, list.scrollHeight - list.clientHeight)
      list.scrollTo({ top: Math.max(0, Math.min(top, max)), behavior })
    },
    [findMessageNode],
  )

  const scrollToBottom = useCallback(() => {
    const list = listRef.current
    if (!list) return
    list.scrollTo({ top: list.scrollHeight })
  }, [])

  /** One mark per message id; a failed write is allowed to retry next time. */
  const markQuietly = useCallback(
    (messageId: string) => {
      if (markedThrough.current === messageId) return
      markedThrough.current = messageId
      void markUpTo(messageId).then((ok) => {
        if (!ok && markedThrough.current === messageId) markedThrough.current = null
      })
    },
    [markUpTo],
  )

  /** The reader is at the newest message: anchor, baseline and server mark all move. */
  const settleAtBottom = useCallback(
    (list = messagesRef.current) => {
      const last = list[list.length - 1]
      if (last) {
        setAnchorId(last.id)
        setSeenIds(new Set(list.map((message) => message.id)))
        setDismissedThrough(null)
        setReadAt((prev) => Math.max(prev, last.ts))
        markQuietly(last.id)
      }
      scrollToBottom()
    },
    [markQuietly, scrollToBottom],
  )

  // --- entry: one and only one positioning ---
  useEffect(() => {
    if (entryDone.current || messages.length === 0) return
    entryDone.current = true

    const targetId = chooseEntryTarget(messages, currentUser, initialReadAt)
    if (!targetId) {
      // Everything is read. The useful place is the newest message, not old history.
      setAnchorId(messages[messages.length - 1].id)
      afterLayout(scrollToBottom)
      return
    }

    setAnchorId(targetId)
    setSeenIds(new Set([targetId]))
    // The first unread sits at the top of the viewport so the reader goes downward.
    // When it is the last message this clamps to the bottom anyway. Entry jumps, it does
    // not animate: a smooth scroll from the top would cross the "load earlier" zone and
    // fire a history fetch the reader never asked for.
    afterLayout(() => scrollToMessage(targetId, 'start', 'auto'))
    // ONE mark, deliberately. Do not advance the local baseline: if the landing was an
    // @ later than the first unread, those skipped messages must stay visible as "上方".
    markQuietly(targetId)
  }, [messages, currentUser, initialReadAt, markQuietly, scrollToBottom, scrollToMessage])

  // --- someone reaches the bottom by scrolling: that batch is read ---
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const onScroll = () => {
      if (distanceToBottom(list) > NEAR_BOTTOM_PX) return
      const current = messagesRef.current
      const last = current[current.length - 1]
      if (!last) return
      if (anchorRef.current === last.id && readAtRef.current >= last.ts) return
      setAnchorId(last.id)
      setSeenIds(new Set(current.map((message) => message.id)))
      setDismissedThrough(null)
      setReadAt((prev) => Math.max(prev, last.ts))
      markQuietly(last.id)
    }
    list.addEventListener('scroll', onScroll, { passive: true })
    return () => list.removeEventListener('scroll', onScroll)
  }, [markQuietly])

  // --- new messages: follow only when the reader was already at the bottom ---
  useEffect(() => {
    const last = messages[messages.length - 1]
    const previousLast = prevLastId.current
    prevLastId.current = last?.id ?? null

    if (!entryDone.current || !last || !previousLast || previousLast === last.id) return
    const list = listRef.current
    if (!list) return
    if (distanceToBottom(list) >= STICK_TO_BOTTOM_PX) return
    settleAtBottom(messages)
  }, [messages, settleAtBottom])

  /** Follow a chip: scroll, move the anchor, and suppress the batch that was just left. */
  const follow = useCallback(
    (messageId: string) => {
      const current = messagesRef.current
      const index = current.findIndex((message) => message.id === messageId)
      const anchorIndex = current.findIndex((message) => message.id === anchorRef.current)
      const last = current[current.length - 1]
      const goingDown = index >= 0 && (anchorIndex < 0 || index > anchorIndex)

      setAnchorId(messageId)
      setSeenIds((previous) => new Set(previous).add(messageId))
      if (goingDown && last) {
        // "I am handling this batch": the messages that already existed must not come
        // straight back as N-1. A message that arrives AFTER this may raise the chip.
        setDismissedThrough({ id: last.id, ts: last.ts })
      }
      scrollToMessage(messageId, 'center')
      markQuietly(messageId)
    },
    [markQuietly, scrollToMessage],
  )

  /**
   * Sending means "I want to keep talking where the conversation is now": jump to the
   * newest message and mark the batch read *after* React has committed the new row.
   * `fresh` is the list the caller just received from the server.
   */
  const goToBottom = useCallback(
    (fresh?: DMMessage[]) => {
      afterLayout(() => settleAtBottom(fresh ?? messagesRef.current))
    },
    [settleAtBottom],
  )

  /** Leaving the conversation marks what is on screen read (used with pagehide). */
  const markAllRead = useCallback(() => {
    const current = messagesRef.current
    const last = current[current.length - 1]
    if (!last) return
    markQuietly(last.id)
  }, [markQuietly])

  return { listRef, jumps, follow, goToBottom, markAllRead }
}

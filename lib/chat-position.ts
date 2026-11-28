import type { DMMessage } from './types'

/**
 * Reading position and unread-chip rules, kept free of React and the DOM so they can be
 * tested. The hook in `components/useChatPosition.ts` owns the scrolling and the network;
 * everything below is pure.
 */

export type UnreadJump = {
  where: 'above' | 'below'
  kind: 'unread' | 'mention'
  messageId: string
  label: string
}

/**
 * How close to the bottom counts as "at the bottom" (px).
 *
 * Rubber-band scrolling and sub-pixel offsets make an exact `0` never true, so the HC
 * rule is a small tolerance rather than equality.
 */
export const NEAR_BOTTOM_PX = 48

/**
 * How close to the bottom must the user be for a newly arrived message to follow them?
 *
 * Larger than `NEAR_BOTTOM_PX` on purpose: the new bubble itself pushes the old bottom
 * up, so by the time we measure, someone who WAS at the bottom is already one message
 * height away. At 48px a two-line message would stop the view following.
 */
export const STICK_TO_BOTTOM_PX = 160

/** Messages from other people, in sent order. */
export function othersOf(messages: DMMessage[], currentUser: string): DMMessage[] {
  return messages.filter((message) => message.from !== currentUser)
}

/**
 * Where entering the conversation should land.
 *
 * Returns the earliest unread message — unless the unread window contains an @ of mine,
 * in which case the earliest such @ wins (being called matters more than chronology).
 * Returns null when nothing is unread; the caller should open at the newest message.
 */
export function chooseEntryTarget(
  messages: DMMessage[],
  currentUser: string,
  readAt: number,
): string | null {
  const unread = othersOf(messages, currentUser).filter((message) => message.ts > readAt)
  if (unread.length === 0) return null
  const mention = unread.find((message) => message.mentions?.includes(currentUser))
  return (mention ?? unread[0]).id
}

/**
 * The chips to show for the current reading position.
 *
 * `readAt` is the baseline that was in force when the conversation opened. It is
 * deliberately NOT advanced by the one-shot mark made on entry: if the landing point is
 * an @ later than the first unread, the skipped messages are still unread *to the reader*
 * and must be reported as "上方 N 条未读". It IS advanced when the user reaches the
 * bottom / sends / leaves, because at that point the backlog really has been seen.
 *
 * `dismissedThrough` is the newest message that existed when the user tapped the below
 * chip. Everything up to it stays hidden even though the server mark may only cover the
 * jump target — otherwise the chip would come straight back as "N-1".
 *
 * `seenIds` are the messages the reader has actually been shown (entry target, jump
 * targets, or the whole list when they reach the bottom). Without it, moving the anchor
 * downward would turn the message that WAS the anchor into "unread above" even though
 * the reader had already seen it; skipped-over messages stay in the count, which is why
 * a set — not a single timestamp — is required.
 */
export function computeJumps(input: {
  messages: DMMessage[]
  currentUser: string
  readAt: number
  anchorId: string | null
  seenIds?: ReadonlySet<string>
  dismissedThrough?: { id: string; ts: number } | null
}): UnreadJump[] {
  const { messages, currentUser, readAt, anchorId, seenIds, dismissedThrough } = input
  if (!anchorId) return []

  const indexOf = new Map<string, number>()
  messages.forEach((message, index) => indexOf.set(message.id, index))
  const anchorIndex = indexOf.get(anchorId)
  if (anchorIndex === undefined) return []

  const dismissedIndex = dismissedThrough ? indexOf.get(dismissedThrough.id) : undefined

  const numbered = othersOf(messages, currentUser)
    .filter((message) => message.ts > readAt && !seenIds?.has(message.id))
    .map((message) => ({ message, index: indexOf.get(message.id) ?? -1 }))
    .filter((item) => item.index >= 0)

  const above = numbered.filter((item) => item.index < anchorIndex)
  const below = numbered.filter((item) => {
    if (item.index <= anchorIndex) return false
    if (!dismissedThrough) return true
    // Prefer the id boundary; fall back to timestamps if that message has fallen out of
    // the loaded window (the list is capped, so the newest messages are the survivors).
    if (dismissedIndex !== undefined) return item.index > dismissedIndex
    return item.message.ts > dismissedThrough.ts
  })

  const jumps: UnreadJump[] = []

  if (above.length > 0) {
    const mention = above.find((item) => item.message.mentions?.includes(currentUser))
    jumps.push({
      where: 'above',
      kind: mention ? 'mention' : 'unread',
      messageId: (mention ?? above[0]).message.id,
      label: mention ? `@你 · 上方 ${above.length} 条未读` : `${above.length} 条未读`,
    })
  }

  if (below.length > 0) {
    const mention = below.find((item) => item.message.mentions?.includes(currentUser))
    jumps.push({
      where: 'below',
      kind: mention ? 'mention' : 'unread',
      messageId: (mention ?? below[0]).message.id,
      label: mention ? `@你 · 下方 ${below.length} 条新消息` : `${below.length} 条新消息`,
    })
  }

  return jumps
}

/**
 * Merge a freshly fetched window with what the client already has.
 *
 * Polling always fetches the NEWEST page (last 100), so replacing state wholesale would
 * throw away every earlier page the reader had loaded by scrolling up — the history
 * would visibly vanish on the next 3-second tick. Keyed by message id (incoming wins:
 * edits/reactions later, if ever, should replace older copies) and ordered by ts.
 */
export function mergeMessagePages(current: DMMessage[], incoming: DMMessage[]): DMMessage[] {
  if (incoming.length === 0) return current
  const byId = new Map<string, DMMessage>()
  for (const message of current) byId.set(message.id, message)
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) => a.ts - b.ts)
}

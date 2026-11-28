import { id } from './ids'
import { p } from './paths'
import { appendJsonl, readJson, readJsonl, withLock, writeJsonAtomic } from './store'
import { getMembership, loadMembers } from './communities'
import { quoteExcerpt, QUOTE_EXCERPT_MAX } from './dm'
import type { DMMessage, MessageRef } from './types'

type ChatMessage = DMMessage

const MAX_BODY = 4000
const DEFAULT_LIMIT = 100
/** Refuse an @ list big enough to be a spam vector rather than a conversation. */
const MAX_MENTIONS = 20

type ReadMarks = { readAt: Record<string, number> }

function readMarksPath(communityId: string): string {
  return `${p.chatMessages(communityId)}.read.json`
}

/**
 * Pull @usernames out of the body.
 *
 * Matching is deliberately conservative: a mention must look like a real username
 * (`@name` where name is the same charset the account rules allow). Anything else is
 * left alone, so `email@host` and `@` in prose never become notifications. Only members
 * of THIS community count — mentioning a stranger must not create a message they can
 * never open.
 */
export function extractMentions(body: string, memberUsernames: Set<string>): string[] {
  const found = new Set<string>()
  for (const match of body.matchAll(/@([a-z0-9_]{3,24})/g)) {
    const name = match[1]
    if (memberUsernames.has(name)) found.add(name)
    if (found.size >= MAX_MENTIONS) break
  }
  return [...found]
}

export async function sendChatMessage(input: {
  communityId: string
  username: string
  body: string
  quote?: MessageRef
}): Promise<ChatMessage> {
  const body = input.body.trim()
  if (!body) throw new Error('empty_message')
  if (body.length > MAX_BODY) throw new Error('message_too_long')
  if (input.quote && input.quote.excerpt.length > QUOTE_EXCERPT_MAX) throw new Error('quote_too_long')

  const membership = await getMembership(input.communityId, input.username)
  if (!membership) throw new Error('not_a_member')

  const members = new Set((await loadMembers(input.communityId)).map((member) => member.username))
  const mentions = extractMentions(body, members)

  const message: ChatMessage = { id: id(), from: input.username, body, ts: Date.now() }
  if (input.quote) message.quote = input.quote
  if (mentions.length > 0) message.mentions = mentions

  await appendJsonl(p.chatMessages(input.communityId), message)
  return message
}

export async function listChatMessages(input: {
  communityId: string
  username: string
  limit?: number
}): Promise<ChatMessage[]> {
  const membership = await getMembership(input.communityId, input.username)
  if (!membership) throw new Error('not_a_member')
  const limit = input.limit && input.limit > 0 ? input.limit : DEFAULT_LIMIT
  const messages = await readJsonl<ChatMessage>(p.chatMessages(input.communityId))
  return messages.slice(-limit)
}

/**
 * Unread count for one member of one community.
 *
 * Derived from the read mark rather than kept as a counter: a counter needs decrementing
 * on every path (read, delete, mute, leave) and one missed path makes it permanently
 * wrong, whereas a timestamp cannot drift.
 */
export async function unreadCount(input: {
  communityId: string
  username: string
}): Promise<number> {
  const membership = await getMembership(input.communityId, input.username)
  if (!membership) return 0
  const messages = await readJsonl<ChatMessage>(p.chatMessages(input.communityId))
  const marks = await readJson<ReadMarks>(readMarksPath(input.communityId), { readAt: {} })
  const since = marks.readAt[input.username] ?? 0
  let count = 0
  for (const message of messages) {
    if (message.ts > since && message.from !== input.username) count += 1
  }
  return count
}

export async function markChatRead(input: {
  communityId: string
  username: string
  now?: number
}): Promise<void> {
  const membership = await getMembership(input.communityId, input.username)
  if (!membership) throw new Error('not_a_member')
  const file = readMarksPath(input.communityId)
  await withLock(file, async () => {
    const marks = await readJson<ReadMarks>(file, { readAt: {} })
    marks.readAt[input.username] = input.now ?? Date.now()
    await writeJsonAtomic(file, marks)
  })
}

/**
 * Mark everything up to a target message as read, in ONE write.
 *
 * This is what "I jumped to the @ / to the first unread" means: a single deliberate
 * action, not one acknowledgement per message. The mark is the target's timestamp,
 * so messages that arrive later stay unread — which is exactly what the down-counter
 * needs to show.
 *
 * Returns the timestamp actually stored, so the caller can render from it immediately
 * instead of waiting for the next SSE round-trip.
 */
export async function markChatReadUpTo(input: {
  communityId: string
  username: string
  messageId: string
}): Promise<number> {
  const membership = await getMembership(input.communityId, input.username)
  if (!membership) throw new Error('not_a_member')
  const messages = await readJsonl<ChatMessage>(p.chatMessages(input.communityId))
  const target = messages.find((message) => message.id === input.messageId)
  if (!target) throw new Error('message_not_found')
  const file = readMarksPath(input.communityId)
  await withLock(file, async () => {
    const marks = await readJson<ReadMarks>(file, { readAt: {} })
    // A read mark may only advance: jumping back to older history must not resurrect
    // unread badges for messages already seen.
    marks.readAt[input.username] = Math.max(marks.readAt[input.username] ?? 0, target.ts)
    await writeJsonAtomic(file, marks)
  })
  return target.ts
}

/**
 * Newest message in the room, for the inbox preview line.
 *
 * Reads the tail of the file rather than denormalising a preview into the community
 * record: group chat already lives in one append-only JSONL, so the last line IS the
 * answer and there is no second copy to keep in sync.
 */
export async function lastChatMessage(communityId: string): Promise<ChatMessage | null> {
  const messages = await readJsonl<ChatMessage>(p.chatMessages(communityId))
  return messages.length > 0 ? messages[messages.length - 1] : null
}

/** Messages that @-mentioned this user since they last read the room. */
export async function unreadMentions(input: {
  communityId: string
  username: string
}): Promise<number> {
  const membership = await getMembership(input.communityId, input.username)
  if (!membership) return 0
  const messages = await readJsonl<ChatMessage>(p.chatMessages(input.communityId))
  const marks = await readJson<ReadMarks>(readMarksPath(input.communityId), { readAt: {} })
  const since = marks.readAt[input.username] ?? 0
  return messages.filter(
    (message) => message.ts > since && message.mentions?.includes(input.username),
  ).length
}

import { createHash } from 'node:crypto'
import { id } from './ids'
import { p } from './paths'
import { appendJsonl, readJson, readJsonl, withLock, writeJsonAtomic } from './store'
import { loadCommunities, loadMembers } from './communities'
import { findUser } from './users'
import type { DMMessage, DMRelation, DMThread, MessageRef } from './types'

type IndexFile = { threads: DMThread[] }
type RelationsFile = { relations: DMRelation[] }

const MAX_BODY = 4000

export function pairKey(a: string, b: string): string {
  return [a, b].sort().join('|')
}

function threadId(a: string, b: string): string {
  return createHash('sha256').update(pairKey(a, b)).digest('hex').slice(0, 32)
}

async function loadIndex(): Promise<DMThread[]> {
  return (await readJson<IndexFile>(p.dmIndex(), { threads: [] })).threads
}

async function saveIndex(threads: DMThread[]): Promise<void> {
  await writeJsonAtomic(p.dmIndex(), { threads })
}

async function loadRelations(): Promise<DMRelation[]> {
  return (await readJson<RelationsFile>(p.dmRelations(), { relations: [] })).relations
}

async function saveRelations(relations: DMRelation[]): Promise<void> {
  await writeJsonAtomic(p.dmRelations(), { relations })
}

export async function areFriends(a: string, b: string): Promise<boolean> {
  return (await loadRelations()).some((relation) => relation.pair === pairKey(a, b))
}

export async function listFriendUsernames(username: string): Promise<string[]> {
  return (await loadRelations())
    .filter((relation) => relation.pair.split('|').includes(username))
    .map((relation) => {
      const [a, b] = relation.pair.split('|')
      return a === username ? b : a
    })
}

export async function sharedCommunities(a: string, b: string): Promise<string[]> {
  const communities = (await loadCommunities()).filter((community) => !community.hiddenAt)
  const shared: string[] = []
  for (const community of communities) {
    const members = await loadMembers(community.id)
    if (members.some((member) => member.username === a) && members.some((member) => member.username === b)) {
      shared.push(community.id)
    }
  }
  return shared
}

/** Records a DM relation. Requires a current shared community unless one already exists. */
async function createRelation(from: string, to: string, originCommunityId?: string): Promise<void> {
  const pair = pairKey(from, to)
  const key = p.dmRelations()
  if ((await loadRelations()).some((relation) => relation.pair === pair)) return
  // Read shared communities outside the relations lock: `loadMembers` takes its own lock key,
  // and holding two keys is not needed for a read-only scan.
  const shared = await sharedCommunities(from, to)
  if (shared.length === 0) throw new Error('dm_not_allowed')
  const origin = originCommunityId && shared.includes(originCommunityId) ? originCommunityId : shared[0]
  await withLock(key, async () => {
    const relations = await loadRelations()
    if (relations.some((relation) => relation.pair === pair)) return
    relations.push({ pair, originCommunityId: origin, createdAt: Date.now() })
    await saveRelations(relations)
  })
}

/** Explicit "add friend": creates the relation without requiring a message. */
export async function addFriend(a: string, b: string, originCommunityId?: string): Promise<void> {
  if (a === b) throw new Error('cannot_dm_self')
  const [from, to] = [await findUser(a), await findUser(b)]
  if (!from || !to) throw new Error('user_not_found')
  if (await areFriends(a, b)) return
  await createRelation(a, b, originCommunityId)
}

/** A quote excerpt is capped so quoting can never double a message's stored size. */
export const QUOTE_EXCERPT_MAX = 120

export function quoteExcerpt(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim()
  return flat.length > QUOTE_EXCERPT_MAX ? `${flat.slice(0, QUOTE_EXCERPT_MAX - 1)}…` : flat
}

export async function sendDM(input: {
  from: string
  to: string
  body: string
  originCommunityId?: string
  quote?: MessageRef
}): Promise<DMMessage> {
  const body = input.body.trim()
  if (!body) throw new Error('empty_message')
  if (body.length > MAX_BODY) throw new Error('message_too_long')
  if (input.from === input.to) throw new Error('cannot_dm_self')
  if (input.quote && input.quote.excerpt.length > QUOTE_EXCERPT_MAX) {
    throw new Error('quote_too_long')
  }
  const [from, to] = [await findUser(input.from), await findUser(input.to)]
  if (!from || !to) throw new Error('user_not_found')
  if (!(await areFriends(input.from, input.to))) {
    await createRelation(input.from, input.to, input.originCommunityId)
  }
  const tid = threadId(input.from, input.to)
  const now = Date.now()
  const message: DMMessage = { id: id(), from: input.from, body, ts: now }
  if (input.quote) message.quote = input.quote

  await withLock(p.dmIndex(), async () => {
    const threads = await loadIndex()
    const existing = threads.find((thread) => thread.id === tid)
    if (existing) {
      existing.lastMessageAt = now
      // Preview is denormalised into the index so the message list never opens a
      // thread file just to show one line.
      existing.lastBody = quoteExcerpt(body)
      existing.lastFrom = input.from
    } else {
      threads.push({
        id: tid,
        a: pairKey(input.from, input.to).split('|')[0],
        b: pairKey(input.from, input.to).split('|')[1],
        createdAt: now,
        lastMessageAt: now,
        lastBody: quoteExcerpt(body),
        lastFrom: input.from,
      })
    }
    await saveIndex(threads)
  })
  await appendJsonl(p.dmThread(tid), message)
  return message
}

/**
 * Mark a thread read for one side. Stored on the thread itself so the unread count needs
 * no extra file per user.
 */
export async function markThreadRead(threadId: string, viewer: string, now = Date.now()): Promise<void> {
  await withLock(p.dmIndex(), async () => {
    const threads = await loadIndex()
    const thread = threads.find((item) => item.id === threadId)
    if (!thread || (thread.a !== viewer && thread.b !== viewer)) throw new Error('forbidden')
    thread.readAt = { ...(thread.readAt ?? {}), [viewer]: now }
    await saveIndex(threads)
  })
}

/** Mark everything up to one message as read, in a single write. See lib/chat.ts. */
export async function markThreadReadUpTo(
  threadId: string,
  viewer: string,
  messageId: string,
): Promise<number> {
  const messages = await listDMMessages(threadId, viewer)
  const target = messages.find((message) => message.id === messageId)
  if (!target) throw new Error('message_not_found')
  await withLock(p.dmIndex(), async () => {
    const threads = await loadIndex()
    const thread = threads.find((item) => item.id === threadId)
    if (!thread || (thread.a !== viewer && thread.b !== viewer)) throw new Error('forbidden')
    thread.readAt = { ...(thread.readAt ?? {}), [viewer]: Math.max(thread.readAt?.[viewer] ?? 0, target.ts) }
    await saveIndex(threads)
  })
  return target.ts
}

export async function listThreads(username: string): Promise<DMThread[]> {
  return (await loadIndex())
    .filter((thread) => thread.a === username || thread.b === username)
    .sort((left, right) => right.lastMessageAt - left.lastMessageAt)
}

export async function listDMMessages(threadId: string, viewer: string): Promise<DMMessage[]> {
  const thread = (await loadIndex()).find((item) => item.id === threadId)
  if (!thread || (thread.a !== viewer && thread.b !== viewer)) throw new Error('forbidden')
  return readJsonl<DMMessage>(p.dmThread(threadId))
}

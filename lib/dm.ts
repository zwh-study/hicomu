import { createHash } from 'node:crypto'
import { id } from './ids'
import { p } from './paths'
import { appendJsonl, readJson, readJsonl, withLock, writeJsonAtomic } from './store'
import { loadCommunities, loadMembers } from './communities'
import { findUser } from './users'
import type { DMMessage, DMRelation, DMThread } from './types'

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

export async function sendDM(input: {
  from: string
  to: string
  body: string
  originCommunityId?: string
}): Promise<void> {
  const body = input.body.trim()
  if (!body) throw new Error('empty_message')
  if (body.length > MAX_BODY) throw new Error('message_too_long')
  if (input.from === input.to) throw new Error('cannot_dm_self')
  const [from, to] = [await findUser(input.from), await findUser(input.to)]
  if (!from || !to) throw new Error('user_not_found')
  if (!(await areFriends(input.from, input.to))) {
    await createRelation(input.from, input.to, input.originCommunityId)
  }
  const tid = threadId(input.from, input.to)
  const now = Date.now()
  await withLock(p.dmIndex(), async () => {
    const threads = await loadIndex()
    const existing = threads.find((thread) => thread.id === tid)
    if (existing) {
      existing.lastMessageAt = now
    } else {
      threads.push({
        id: tid,
        a: pairKey(input.from, input.to).split('|')[0],
        b: pairKey(input.from, input.to).split('|')[1],
        createdAt: now,
        lastMessageAt: now,
      })
    }
    await saveIndex(threads)
  })
  await appendJsonl(p.dmThread(tid), {
    id: id(),
    from: input.from,
    body,
    ts: now,
  } satisfies DMMessage)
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

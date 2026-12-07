import { randomUUID } from 'node:crypto'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'

export type FeedbackCategory = 'feature' | 'bug' | 'privacy' | 'report' | 'other'
export type FeedbackStatus = 'pending' | 'resolved'

export interface FeedbackItem {
  id: string
  category: FeedbackCategory
  content: string
  contact?: string
  username?: string
  displayName?: string
  status: FeedbackStatus
  createdAt: number
  resolvedAt?: number
  resolvedBy?: string
  reply?: string
  repliedAt?: number
  repliedBy?: string
}

const MAX_FEEDBACK_ITEMS = 300

export async function listFeedback(): Promise<FeedbackItem[]> {
  const raw = await readJson<FeedbackItem[]>(p.siteFeedback(), [])
  return Array.isArray(raw) ? raw.sort((a, b) => b.createdAt - a.createdAt) : []
}

export async function createFeedback(input: {
  category: FeedbackCategory
  content: string
  contact?: string
  username?: string
  displayName?: string
}): Promise<FeedbackItem> {
  const item: FeedbackItem = {
    id: randomUUID(),
    category: input.category,
    content: input.content.trim().slice(0, 2000),
    ...(input.contact?.trim() ? { contact: input.contact.trim().slice(0, 120) } : {}),
    ...(input.username ? { username: input.username } : {}),
    ...(input.displayName ? { displayName: input.displayName } : {}),
    status: 'pending',
    createdAt: Date.now(),
  }

  await withLock(p.siteFeedback(), async () => {
    const existing = await readJson<FeedbackItem[]>(p.siteFeedback(), [])
    const list = Array.isArray(existing) ? existing : []
    const next = [item, ...list].slice(0, MAX_FEEDBACK_ITEMS)
    await writeJsonAtomic(p.siteFeedback(), next)
  })

  return item
}

export async function listFeedbackByUser(username: string): Promise<FeedbackItem[]> {
  const all = await listFeedback()
  return all.filter((item) => item.username === username)
}

export async function updateFeedbackStatus(
  id: string,
  status: FeedbackStatus,
  actor: string,
  reply?: string,
): Promise<FeedbackItem | null> {
  let updated: FeedbackItem | null = null
  const cleanReply = typeof reply === 'string' ? reply.trim().slice(0, 1000) : undefined
  await withLock(p.siteFeedback(), async () => {
    const existing = await readJson<FeedbackItem[]>(p.siteFeedback(), [])
    const list = Array.isArray(existing) ? existing : []
    const next = list.map((item) => {
      if (item.id !== id) return item
      updated = {
        ...item,
        status,
        ...(status === 'resolved'
          ? { resolvedAt: Date.now(), resolvedBy: actor }
          : { resolvedAt: undefined, resolvedBy: undefined }),
        ...(cleanReply !== undefined
          ? cleanReply
            ? { reply: cleanReply, repliedAt: Date.now(), repliedBy: actor }
            : { reply: undefined, repliedAt: undefined, repliedBy: undefined }
          : {}),
      }
      return updated
    })
    if (updated) await writeJsonAtomic(p.siteFeedback(), next)
  })
  return updated
}

export async function deleteFeedback(id: string): Promise<boolean> {
  let removed = false
  await withLock(p.siteFeedback(), async () => {
    const existing = await readJson<FeedbackItem[]>(p.siteFeedback(), [])
    const list = Array.isArray(existing) ? existing : []
    const next = list.filter((item) => item.id !== id)
    if (next.length !== list.length) {
      removed = true
      await writeJsonAtomic(p.siteFeedback(), next)
    }
  })
  return removed
}

import { id } from './ids'
import { p } from './paths'
import { appendJsonl, readJsonl } from './store'
import { getMembership } from './communities'
import type { DMMessage } from './types'

type ChatMessage = DMMessage

const MAX_BODY = 4000
const DEFAULT_LIMIT = 100

export async function sendChatMessage(input: {
  communityId: string
  username: string
  body: string
}): Promise<void> {
  const body = input.body.trim()
  if (!body) throw new Error('empty_message')
  if (body.length > MAX_BODY) throw new Error('message_too_long')
  const membership = await getMembership(input.communityId, input.username)
  if (!membership) throw new Error('not_a_member')
  await appendJsonl(p.chatMessages(input.communityId), {
    id: id(),
    from: input.username,
    body,
    ts: Date.now(),
  } satisfies ChatMessage)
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

import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById } from '../../../../../lib/communities'
import {
  listChatMessages,
  markChatRead,
  markChatReadUpTo,
  sendChatMessage,
  unreadCount,
  unreadMentions,
} from '../../../../../lib/chat'
import { parseQuote } from '../../../../../lib/quote'
import type { Community } from '../../../../../lib/types'

/** A private community looks non-existent to outsiders; other visibilities read as 403. */
function memberError(community: Community): Response {
  return community.visibility === 'private'
    ? apiError('not_found', '社区不存在', 404)
    : apiError('not_a_member', '不是成员', 403)
}

function chatError(error: unknown, community: Community | null): Response {
  const code = (error as Error).message
  if (code === 'not_a_member') return community ? memberError(community) : apiError('not_a_member', '不是成员', 403)
  if (code === 'empty_message' || code === 'message_too_long') return apiError(code, '消息不合规', 400)
  if (code === 'quote_too_long') return apiError(code, '引用内容过长', 400)
  if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
  return apiError('internal_error', '操作失败', 500)
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  let community: Community | null = null
  try {
    const { id } = await context.params
    community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const messages = await listChatMessages({ communityId: id, username: user.username })
    const unread = await unreadCount({ communityId: id, username: user.username })
    const mentions = await unreadMentions({ communityId: id, username: user.username })
    return json({ messages, unread, mentions })
  } catch (error) {
    return chatError(error, community)
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  let body: { body?: string; quote?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  let community: Community | null = null
  try {
    const { id } = await context.params
    community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    if (typeof body.body !== 'string' || !body.body) return apiError('invalid_input', '消息为空', 400)
    const quote = parseQuote(body.quote)
    if (quote === 'invalid') return apiError('invalid_input', '引用格式不正确', 400)
    const message = await sendChatMessage({ communityId: id, username: user.username, body: body.body, quote })
    return json({ message }, { status: 201 })
  } catch (error) {
    return chatError(error, community)
  }
}

/** Mark the room read for this member. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }
  let body: { upTo?: unknown }
  try {
    const parsed = (await request.json().catch(() => ({}))) as unknown
    if (parsed && typeof parsed === 'object') body = parsed as typeof body
    else body = {}
  } catch {
    body = {}
  }

  let community: Community | null = null
  try {
    const { id } = await context.params
    community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    if (typeof body.upTo === 'string' && body.upTo) {
      // One deliberate "I jumped here" action — not one acknowledgement per message.
      const at = await markChatReadUpTo({ communityId: id, username: user.username, messageId: body.upTo })
      return json({ ok: true, readAt: at })
    }
    await markChatRead({ communityId: id, username: user.username })
    return json({ ok: true })
  } catch (error) {
    return chatError(error, community)
  }
}

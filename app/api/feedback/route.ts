import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { optionalUser, requireUserFromRequest } from '../../../lib/session'
import { isSiteAdmin } from '../../../lib/users'
import {
  createFeedback,
  deleteFeedback,
  listFeedback,
  listFeedbackByUser,
  updateFeedbackStatus,
  type FeedbackCategory,
} from '../../../lib/feedback'

const VALID_CATEGORIES = new Set<FeedbackCategory>(['feature', 'bug', 'privacy', 'report', 'other'])

export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }
  if (isSiteAdmin(user)) {
    return json({ ok: true, items: await listFeedback() })
  }
  return json({ ok: true, items: await listFeedbackByUser(user.username) })
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  let body: { category?: unknown; content?: unknown; contact?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const content = typeof body.content === 'string' ? body.content.trim() : ''
  if (!content) return apiError('invalid_input', '请填写反馈内容', 400)
  if (content.length > 2000) return apiError('invalid_input', '反馈内容不能超过 2000 字', 400)

  const category: FeedbackCategory =
    typeof body.category === 'string' && VALID_CATEGORIES.has(body.category as FeedbackCategory)
      ? (body.category as FeedbackCategory)
      : 'other'
  const contact = typeof body.contact === 'string' ? body.contact.trim().slice(0, 120) : undefined
  const user = await optionalUser()

  const item = await createFeedback({
    category,
    content,
    contact,
    username: user?.username,
    displayName: user?.displayName,
  })
  return json({ ok: true, item }, { status: 201 })
}

export async function PATCH(request: Request) {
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
  if (!isSiteAdmin(user)) return apiError('forbidden', '仅站点管理员可操作', 403)

  let body: { id?: unknown; status?: unknown; reply?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const id = typeof body.id === 'string' ? body.id.trim() : ''
  const reply = typeof body.reply === 'string' ? body.reply : undefined
  const status =
    body.status === 'resolved' || body.status === 'pending'
      ? body.status
      : reply !== undefined
        ? 'resolved'
        : null
  if (!id || !status) return apiError('invalid_input', '参数不完整', 400)

  const item = await updateFeedbackStatus(id, status, user.username, reply)
  if (!item) return apiError('not_found', '反馈不存在', 404)
  return json({ ok: true, item })
}

export async function DELETE(request: Request) {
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
  if (!isSiteAdmin(user)) return apiError('forbidden', '仅站点管理员可操作', 403)

  let body: { id?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (!id) return apiError('invalid_input', '缺少 id', 400)

  const ok = await deleteFeedback(id)
  if (!ok) return apiError('not_found', '反馈不存在', 404)
  return json({ ok: true })
}

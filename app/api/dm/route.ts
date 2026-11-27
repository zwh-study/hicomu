import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { listThreads, sendDM } from '../../../lib/dm'

/** DM service errors are caller mistakes, not server faults — map them to 4xx. */
function dmError(error: unknown, fallback: string): Response {
  const code = (error as Error).message
  if (code === 'empty_message') return apiError(code, '消息为空', 400)
  if (code === 'message_too_long') return apiError(code, '消息过长', 400)
  if (code === 'cannot_dm_self') return apiError(code, '不能给自己发消息', 400)
  if (code === 'dm_not_allowed') return apiError(code, '你们还不能私聊', 403)
  if (code === 'user_not_found') return apiError(code, '用户不存在', 404)
  return apiError('internal_error', fallback, 500)
}

export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    return json({ threads: await listThreads(user.username) })
  } catch {
    return apiError('internal_error', '加载失败', 500)
  }
}

export async function POST(request: Request) {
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

  let body: { to?: string; body?: string; originCommunityId?: string }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  // `from` is ALWAYS the session user — never read from the body.
  if (typeof body.to !== 'string' || !body.to || typeof body.body !== 'string') {
    return apiError('invalid_input', '缺少字段', 400)
  }
  // A whitespace-only body must hit the same 400 as an empty one.
  if (!body.body.trim()) return apiError('empty_message', '消息为空', 400)

  try {
    await sendDM({
      from: user.username,
      to: body.to,
      body: body.body,
      originCommunityId: typeof body.originCommunityId === 'string' ? body.originCommunityId : undefined,
    })
    return json({ ok: true }, { status: 201 })
  } catch (error) {
    return dmError(error, '发送失败')
  }
}

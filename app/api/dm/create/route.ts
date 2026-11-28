import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { openDM } from '../../../../lib/dm'

/** User-facing text for each known failure; unknown errors stay a generic 500. */
function dmError(error: unknown): Response {
  const code = (error as Error).message
  if (code === 'cannot_dm_self') return apiError(code, '不能给自己发消息', 400)
  if (code === 'dm_not_allowed') return apiError(code, '你们还不能私聊', 403)
  if (code === 'user_not_found') return apiError(code, '用户不存在', 404)
  return apiError('internal_error', '创建失败', 500)
}

/**
 * Create (or reuse) a DM thread WITHOUT a first message.
 *
 * `POST /api/dm` remains the send endpoint and still rejects an empty body. Opening a
 * conversation is a different intent, so it gets its own route instead of weakening the
 * send contract.
 */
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

  let body: { to?: unknown; originSpaceId?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (typeof body.to !== 'string' || !body.to) return apiError('invalid_input', '缺少联系人', 400)

  try {
    const opened = await openDM({
      from: user.username,
      to: body.to,
      originSpaceId:
        typeof body.originSpaceId === 'string' ? body.originSpaceId : undefined,
    })
    return json(opened, { status: 201 })
  } catch (error) {
    return dmError(error)
  }
}

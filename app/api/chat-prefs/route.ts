import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { getChatPrefs, toggleChatPref } from '../../../lib/chat-prefs'

/**
 * Pin / mute, one conversation at a time.
 *
 * Both are "my side" settings — they change nothing for anyone else — which is why this
 * route takes an id and a field rather than replacing a whole blob: a stale client can
 * flip one flag without stomping the other.
 */
export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }
  return json({ prefs: await getChatPrefs(user.username) })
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

  let body: { id?: unknown; field?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (typeof body.id !== 'string' || !body.id) return apiError('invalid_input', '缺少会话', 400)
  if (body.field !== 'pinned' && body.field !== 'muted') {
    return apiError('invalid_input', '字段不合法', 400)
  }

  try {
    const prefs = await toggleChatPref(user.username, body.field, body.id)
    return json({ prefs })
  } catch {
    return apiError('internal_error', '保存失败', 500)
  }
}

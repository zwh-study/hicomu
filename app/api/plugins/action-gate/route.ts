import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import {
  ACTION_GATE_METHODS,
  MAX_DM_BATCH_RECIPIENTS,
  signActionGateToken,
} from '../../../../lib/action-gate'
import { findUser } from '../../../../lib/users'

/**
 * Mints a short-lived, single-use, HMAC-signed Action Gate token ONLY when the user
 * clicks "确认发送" in the native host confirmation modal.
 * Never reachable from inside a plugin iframe (which is opaque-origin + `connect-src 'none'`).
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

  let body: { spaceId?: unknown; pluginId?: unknown; method?: unknown; params?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const spaceId = typeof body.spaceId === 'string' ? body.spaceId.trim() : ''
  const pluginId = typeof body.pluginId === 'string' ? body.pluginId.trim() : ''
  const method = typeof body.method === 'string' ? body.method.trim() : ''
  const params =
    typeof body.params === 'object' && body.params !== null && !Array.isArray(body.params)
      ? (body.params as Record<string, unknown>)
      : null

  if (!spaceId || !pluginId || !ACTION_GATE_METHODS.has(method) || !params) {
    return apiError('invalid_input', '确认请求参数不合法', 400)
  }

  const msgBody = typeof params.body === 'string' ? params.body.trim() : ''
  if (!msgBody || msgBody.length > 4000) {
    return apiError('invalid_input', '消息内容不能为空或超过 4000 字', 400)
  }

  if (method === 'dm.send') {
    const rawTo = Array.isArray(params.to)
      ? params.to.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : typeof params.to === 'string' && params.to.trim()
        ? [params.to.trim()]
        : []
    const uniqueTo = [...new Set(rawTo)]
    if (uniqueTo.length === 0) return apiError('invalid_input', '请至少指定一位接收人', 400)
    if (uniqueTo.length > MAX_DM_BATCH_RECIPIENTS) {
      return apiError('too_many_recipients', `单次最多向 ${MAX_DM_BATCH_RECIPIENTS} 位用户发送私信`, 400)
    }
  }

  const token = signActionGateToken({
    actor: user.username,
    spaceId,
    pluginId,
    method,
    params,
  })

  // Optional display names for recipients so the modal can confirm clearly if needed.
  let recipientNames: Array<{ username: string; displayName: string }> | undefined
  if (method === 'dm.send') {
    const rawTo = Array.isArray(params.to)
      ? params.to.filter((x): x is string => typeof x === 'string')
      : typeof params.to === 'string'
        ? [params.to]
        : []
    const uniqueTo = [...new Set(rawTo)].slice(0, MAX_DM_BATCH_RECIPIENTS)
    recipientNames = await Promise.all(
      uniqueTo.map(async (u) => ({
        username: u,
        displayName: (await findUser(u))?.displayName ?? u,
      })),
    )
  }

  return json({ ok: true, token, ...(recipientNames ? { recipientNames } : {}) })
}

import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { isSiteAdmin } from '../../../../../../lib/users'
import { reviewCommunityPlugin } from '../../../../../../lib/community-plugins'
import { appendSiteAudit } from '../../../../../../lib/audit'

/**
 * Site review endpoint. Official plugins never come through here; every community
 * plugin version must be approved before it can be listed and installed.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ pluginId: string }> },
) {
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
  if (!isSiteAdmin(user)) return apiError('forbidden', '没有权限', 403)

  let body: { action?: unknown; version?: unknown; note?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }
  const action = body.action
  if (action !== 'approve' && action !== 'reject' && action !== 'delist' && action !== 'restore') {
    return apiError('invalid_input', '不认识这个操作', 400)
  }

  const { pluginId } = await context.params
  try {
    await reviewCommunityPlugin({
      pluginId,
      action,
      actor: user.username,
      ...(typeof body.version === 'string' ? { version: body.version } : {}),
      ...(typeof body.note === 'string' ? { note: body.note } : {}),
    })
    await appendSiteAudit({
      actor: user.username,
      action: `plugin.${action}`,
      targetType: 'plugin',
      targetId: pluginId,
      ...(typeof body.version === 'string' ? { meta: { version: body.version } } : {}),
    })
    return json({ ok: true })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'unknown_plugin') return apiError(code, '插件不存在', 404)
    if (code === 'not_pending') return apiError(code, '这个版本不在待审状态', 409)
    if (code === 'invalid_version' || code === 'invalid_action') {
      return apiError(code, '请求格式错误', 400)
    }
    console.warn('[plugins] review failed:', error)
    return apiError('internal_error', '操作失败', 500)
  }
}

import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { getCommunityPluginCode, rollbackAuthorPlugin } from '../../../../../../lib/community-plugins'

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

  let body: { targetVersion?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const targetVersion = typeof body.targetVersion === 'string' ? body.targetVersion.trim() : ''
  if (!targetVersion) return apiError('invalid_input', '缺少目标版本号', 400)

  try {
    const { pluginId } = await context.params
    const result = await rollbackAuthorPlugin({
      pluginId,
      targetVersion,
      actor: user.username,
    })
    const code = (await getCommunityPluginCode(pluginId, result.version)) ?? ''
    return json({ ok: true, ...result, code })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError(code, '没有权限回滚这个插件', 403)
    if (code === 'unknown_plugin' || code === 'unknown_version') {
      return apiError(code, '找不到对应的插件或版本', 404)
    }
    return apiError('internal_error', '回滚失败', 500)
  }
}

import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { ensureExploreSpace } from '../../../../lib/communities'
import { isSiteAdmin } from '../../../../lib/users'
import { isOrderablePluginId, saveSpaceContentOrder } from '../../../../lib/content-order'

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

  if (!isSiteAdmin(user)) {
    return apiError('forbidden', '只有站点管理员可以排序探索内容', 403)
  }

  let body: { pluginId?: unknown; ids?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (!isOrderablePluginId(body.pluginId)) {
    return apiError('invalid_plugin', '该插件不支持手动排序', 400)
  }

  try {
    const space = await ensureExploreSpace()
    const ids = await saveSpaceContentOrder(space.id, body.pluginId, body.ids, user.username)
    return json({ pluginId: body.pluginId, ids })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_order') return apiError(code, '排序列表不合法', 400)
    return apiError('internal_error', '保存失败', 500)
  }
}

import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { isOrderablePluginId, saveSpaceContentOrder } from '../../../../../lib/content-order'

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
    const { id } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const membership = await getMembership(id, user.username)
    if (!membership) return apiError('not_found', '社区不存在', 404)
    if (membership.role !== 'owner' && membership.role !== 'admin') {
      return apiError('forbidden', '只有社区管理者可以排序', 403)
    }

    const ids = await saveSpaceContentOrder(id, body.pluginId, body.ids, user.username)
    return json({ pluginId: body.pluginId, ids })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_order') return apiError(code, '排序列表不合法', 400)
    return apiError('internal_error', '保存失败', 500)
  }
}

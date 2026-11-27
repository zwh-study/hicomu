import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { getInstalledPluginStates, setPluginEnabled } from '../../../../../lib/plugins/host'

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    if (!(await getMembership(id, user.username))) {
      if (community.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    return json({ plugins: await getInstalledPluginStates(id) })
  } catch (error) {
    if ((error as Error).message === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '加载失败', 500)
  }
}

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

  let body: { pluginId?: string; enabled?: boolean }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const membership = await getMembership(id, user.username)
    if (!membership) {
      if (community.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    if (membership.role !== 'owner' && membership.role !== 'admin') {
      return apiError('forbidden', '没有权限', 403)
    }
    if (!body.pluginId || typeof body.enabled !== 'boolean') return apiError('invalid_input', '缺少字段', 400)
    await setPluginEnabled(id, body.pluginId, body.enabled)
    return json({ ok: true })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'core_plugin') return apiError(code, '核心插件不能停用', 409)
    if (code === 'plugin_not_installed' || code === 'unknown_plugin') return apiError('not_found', '插件不存在', 404)
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '修改失败', 500)
  }
}

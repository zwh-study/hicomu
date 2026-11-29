import { apiError, assertSameOrigin, json } from '../../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../../lib/session'
import { getHomeById } from '../../../../../../../lib/homes'
import { loadEditablePortal, savePortalConfig } from '../../../../../../../lib/portal'
import { MAX_MODULE_TITLE, MODULE_ID_RE } from '../../../../../../../lib/portal-modules'
import { parseTextBlockConfig, TEXT_BLOCK_PLUGIN_ID } from '../../../../../../../lib/text-block'

/** Owner-only inline edit for one home module instance (text block today). */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; moduleId: string }> },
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

  let body: { title?: unknown; config?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id, moduleId } = await context.params
    if (!MODULE_ID_RE.test(moduleId)) return apiError('not_found', '模块不存在', 404)
    const home = await getHomeById(id)
    if (!home || home.hiddenAt || home.ownerUsername !== user.username) {
      return apiError('not_found', '家不存在', 404)
    }

    const portal = await loadEditablePortal(id, 'home')
    const module = portal.modules.find((entry) => entry.id === moduleId)
    if (!module) return apiError('not_found', '模块不存在', 404)
    if (module.pluginId !== TEXT_BLOCK_PLUGIN_ID) {
      return apiError('invalid_module', '这个模块不能这样编辑', 400)
    }

    const config = parseTextBlockConfig(body.config)
    if (body.title !== undefined && typeof body.title !== 'string') {
      return apiError('invalid_input', '标题不合规', 400)
    }
    const title = typeof body.title === 'string' ? body.title.trim() : (module.title ?? '')
    if ([...title].length > MAX_MODULE_TITLE) {
      return apiError('invalid_input', '标题太长', 400)
    }
    module.config = { ...config }
    if (title) module.title = title
    else delete module.title

    await savePortalConfig(id, portal, user.username)
    return json({ title, config })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_config') return apiError(code, '文字内容不合规', 400)
    if (code === 'text_too_long') return apiError(code, '文字太长，最多 5000 字', 400)
    if (code === 'invalid_portal') return apiError(code, '布局配置不合规', 400)
    if (code === 'invalid_community_id') return apiError('not_found', '家不存在', 404)
    return apiError('internal_error', '保存失败', 500)
  }
}

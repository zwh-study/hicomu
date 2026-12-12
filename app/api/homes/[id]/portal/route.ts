import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getHomeById } from '../../../../../lib/homes'
import { editPortalModule, publishPortalLayout, savePortalConfig, savePortalLayouts } from '../../../../../lib/portal'

/** Owner-only home module list. The ordered instances are authoritative for the page. */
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

  let body: { portal?: unknown; layoutEdit?: unknown; publishLayout?: unknown; editModule?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id } = await context.params
    const home = await getHomeById(id)
    if (!home || home.hiddenAt || home.ownerUsername !== user.username) {
      return apiError('not_found', '家不存在', 404)
    }
    const portal = 'publishLayout' in body
      ? await publishPortalLayout(id, user.username, body.publishLayout)
      : 'layoutEdit' in body
        ? await savePortalLayouts(id, user.username, body.layoutEdit)
        : 'editModule' in body
          ? await editPortalModule(id, user.username, body.editModule)
          : await savePortalConfig(id, body.portal, user.username)
    return json({ portal })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'portal_conflict') return apiError(code, '布局已更新，请刷新后重试', 409)
    if (code === 'invalid_portal') return apiError(code, '布局配置不合规', 400)
    if (code === 'invalid_community_id') return apiError('not_found', '家不存在', 404)
    return apiError('internal_error', '保存失败', 500)
  }
}

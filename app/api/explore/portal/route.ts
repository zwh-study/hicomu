import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { isSiteAdmin } from '../../../../lib/users'
import { ensureExploreSpace } from '../../../../lib/communities'
import { savePortalConfig } from '../../../../lib/portal'

/** Site owner/admin PATCH for the ordered module list on `/explore`. */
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
  if (!isSiteAdmin(user)) return apiError('forbidden', '没有权限', 403)

  let body: { portal?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const space = await ensureExploreSpace()
    // `savePortalConfig` validates every module's plugin against the Space kind, so the
    // site-wide explore feed cannot be smuggled into a community/home and vice versa.
    const portal = await savePortalConfig(space.id, body.portal, user.username)
    return json({ portal })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_portal') return apiError(code, '布局配置不合规', 400)
    if (code === 'invalid_space') return apiError('not_found', '探索页不存在', 404)
    return apiError('internal_error', '保存失败', 500)
  }
}

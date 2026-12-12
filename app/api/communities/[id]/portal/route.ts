import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { loadCommunityManifest } from '../../../../../lib/plugins/host'
import { editPortalModule, publishPortalLayout, savePortalConfig, savePortalLayouts } from '../../../../../lib/portal'

async function managerAccess(spaceId: string, username: string): Promise<'ok' | 'forbidden' | 'not_found'> {
  const community = await getCommunityById(spaceId)
  if (!community || community.hiddenAt) return 'not_found'
  const membership = await getMembership(spaceId, username)
  if (!membership) return 'not_found'
  if (membership.role !== 'owner' && membership.role !== 'admin' && membership.role !== 'builder') {
    return 'forbidden'
  }
  return 'ok'
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id } = await context.params
    const access = await managerAccess(id, user.username)
    if (access === 'not_found') return apiError('not_found', '社区不存在', 404)
    if (access === 'forbidden') return apiError('forbidden', '没有权限', 403)
    const manifest = await loadCommunityManifest(id)
    return json({ portal: manifest.portal ?? null, layout: manifest.layout })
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
    const access = await managerAccess(id, user.username)
    if (access === 'not_found') return apiError('not_found', '社区不存在', 404)
    if (access === 'forbidden') return apiError('forbidden', '没有权限', 403)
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
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '保存失败', 500)
  }
}

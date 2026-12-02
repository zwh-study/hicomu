import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { isSiteAdmin } from '../../../lib/users'
import { ensureExploreSpace, updateSpace } from '../../../lib/communities'
import { loadCommunityManifest, saveCommunityManifest } from '../../../lib/plugins/host'

/**
 * Site owner/admin settings for the explore Space. Only name, intro and theme colour are
 * editable; visibility stays public — explore is the site's public reading surface.
 */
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

  let body: { name?: unknown; intro?: unknown; primary?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (body.name !== undefined) {
    if (typeof body.name !== 'string') return apiError('invalid_input', '名字不合规', 400)
    const name = body.name.trim()
    if (name.length < 2 || name.length > 40) return apiError('invalid_name', '名字要 2-40 个字', 400)
  }
  if (body.intro !== undefined && typeof body.intro !== 'string') {
    return apiError('invalid_input', '简介不合规', 400)
  }

  try {
    const space = await ensureExploreSpace()
    const updated = await updateSpace(space.id, (target) => {
      if (target.kind !== 'explore') return
      if (typeof body.name === 'string') target.name = body.name.trim()
      if (typeof body.intro === 'string') target.intro = body.intro.trim().slice(0, 300)
      if (typeof body.primary === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primary)) {
        target.theme = { ...target.theme, primary: body.primary }
      }
      target.visibility = 'public'
    })
    if (!updated || updated.kind !== 'explore') return apiError('not_found', '探索页不存在', 404)

    // Keep the manifest in sync, the same way community/home settings do.
    const manifest = await loadCommunityManifest(updated.id)
    manifest.visibility = 'public'
    manifest.theme = updated.theme
    await saveCommunityManifest(updated.id, manifest)
    return json({ space: updated })
  } catch {
    return apiError('internal_error', '保存失败', 500)
  }
}

import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { updateSpace } from '../../../../lib/communities'
import { getHomeById } from '../../../../lib/homes'
import { loadCommunityManifest, saveCommunityManifest } from '../../../../lib/plugins/host'
import type { HomeVisibility } from '../../../../lib/types'

const HOME_VISIBILITIES = new Set<HomeVisibility>(['self', 'friends', 'public'])

/**
 * Owner-only home settings (name, intro, privacy switch). A home address follows the
 * owner's HC号 and is not editable here.
 */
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

  let body: { name?: unknown; intro?: unknown; visibility?: unknown; primary?: unknown }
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
    // A non-owner gets the same answer as a bad id: settings never confirm a home exists.
    if (!home || home.hiddenAt || home.ownerUsername !== user.username) {
      return apiError('not_found', '家不存在', 404)
    }

    if (body.name !== undefined) {
      if (typeof body.name !== 'string') return apiError('invalid_input', '名字不合规', 400)
      const name = body.name.trim()
      if (name.length < 2 || name.length > 40) return apiError('invalid_name', '名字要 2-40 个字', 400)
    }
    if (body.visibility !== undefined && !HOME_VISIBILITIES.has(body.visibility as HomeVisibility)) {
      return apiError('invalid_input', '可见性不合法', 400)
    }

    const updated = await updateSpace(id, (target) => {
      if (target.kind !== 'home') return
      if (typeof body.name === 'string') target.name = body.name.trim()
      if (typeof body.intro === 'string') target.intro = body.intro.trim().slice(0, 300)
      if (body.visibility !== undefined) target.visibility = body.visibility as HomeVisibility
      if (typeof body.primary === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primary)) {
        target.theme = { ...target.theme, primary: body.primary }
      }
    })
    if (!updated || updated.kind !== 'home') return apiError('not_found', '家不存在', 404)

    // Keep the manifest in sync with the Space index, the same way community settings do.
    const manifest = await loadCommunityManifest(id)
    manifest.visibility = updated.visibility
    manifest.theme = updated.theme
    await saveCommunityManifest(id, manifest)
    return json({ home: updated })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_community_id') return apiError('not_found', '家不存在', 404)
    return apiError('internal_error', '保存失败', 500)
  }
}

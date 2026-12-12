import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { forkCommunityPlugin } from '../../../../../lib/community-plugins'
import { getSpaceById } from '../../../../../lib/communities'
import { installPlugin } from '../../../../../lib/plugins/host'

/**
 * Fork an approved public plugin into a space the caller manages, creating an independent
 * editable copy so they can customize it with AI or Expert Mode.
 */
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

  let body: { targetSpaceId?: unknown; name?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const targetSpaceId = typeof body.targetSpaceId === 'string' ? body.targetSpaceId : ''
  if (!targetSpaceId) return apiError('invalid_input', '请选择目标空间', 400)

  const { pluginId } = await context.params
  try {
    const forked = await forkCommunityPlugin({
      pluginId,
      targetSpaceId,
      actor: user.username,
      name: typeof body.name === 'string' ? body.name : undefined,
    })
    await installPlugin(targetSpaceId, forked.pluginId)
    const space = await getSpaceById(targetSpaceId)
    const studioUrl =
      space?.kind === 'home'
        ? `/h/${space.slug}/settings/layout`
        : space?.kind === 'explore'
          ? '/explore/settings/layout'
          : space
            ? `/c/${space.slug}/settings/layout`
            : '/plugins'
    return json({
      ok: true,
      pluginId: forked.pluginId,
      version: forked.version,
      name: forked.manifest.name,
      studioUrl,
    })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'unknown_plugin' || code === 'not_public') {
      return apiError('not_found', '公共插件不存在或尚未上架', 404)
    }
    if (code === 'forbidden') return apiError(code, '没有目标空间的编辑权限', 403)
    if (code.startsWith('invalid_')) return apiError(code, '插件名称不合规', 400)
    console.warn('[plugins/fork] failed:', error)
    return apiError('internal_error', '复制失败，请稍后再试', 500)
  }
}

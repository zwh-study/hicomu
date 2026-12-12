import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { getSpaceById } from '../../../../lib/communities'
import { loadContent } from '../../../../lib/content'
import { setBlogPlacements } from '../../../../lib/blog-republish'

/** The blog editor's publish-location switchboard. */
export async function POST(request: Request) {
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

  let body: { sourceSpaceId?: unknown; contentId?: unknown; spaceIds?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (
    typeof body.sourceSpaceId !== 'string' ||
    typeof body.contentId !== 'string' ||
    !Array.isArray(body.spaceIds) ||
    body.spaceIds.some((id) => typeof id !== 'string')
  ) {
    return apiError('invalid_input', '缺少字段', 400)
  }

  try {
    const source = await getSpaceById(body.sourceSpaceId)
    if (!source) return apiError('not_found', '空间不存在', 404)
    const item = (await loadContent(source.id, 'blog')).find((entry) => entry.id === body.contentId)
    if (!item) return apiError('not_found', '博客不存在', 404)
    if (item.authorUsername !== user.username) return apiError('forbidden', '没有权限', 403)
    await setBlogPlacements({
      source,
      item,
      actor: user,
      spaceIds: body.spaceIds,
    })
    return json({ ok: true })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError(code, '没有权限', 403)
    if (code === 'invalid_source') return apiError(code, '这篇博客现在不能发布', 409)
    if (code === 'invalid_community_id') return apiError('not_found', '空间不存在', 404)
    return apiError('internal_error', '发布位置更新失败', 500)
  }
}

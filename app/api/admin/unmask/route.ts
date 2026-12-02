import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { isSiteAdmin } from '../../../../lib/users'
import { loadContent } from '../../../../lib/content'
import { appendSiteAudit } from '../../../../lib/audit'

/**
 * The ONLY path that reveals an anonymous author's identity. Site-admin only, and the
 * audit entry is written BEFORE the author is returned so no reveal can go unrecorded.
 */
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
  if (!isSiteAdmin(user)) return apiError('forbidden', '只有站点管理员可以揭开', 403)

  let body: { spaceId?: string; pluginId?: string; contentId?: string; reason?: string }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (
    typeof body.spaceId !== 'string' ||
    typeof body.pluginId !== 'string' ||
    typeof body.contentId !== 'string' ||
    !body.spaceId ||
    !body.pluginId ||
    !body.contentId
  ) {
    return apiError('invalid_input', '缺少字段', 400)
  }

  // Shape checks before any filesystem access: a crafted spaceId/pluginId must
  // never reach `path.join` inside `loadContent` (path traversal).
  const COMMUNITY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const PLUGIN_ID_RE = /^[a-z0-9-]{1,32}$/
  if (!COMMUNITY_ID_RE.test(body.spaceId) || !PLUGIN_ID_RE.test(body.pluginId)) {
    return apiError('not_found', '内容不存在', 404)
  }

  try {
    const item = (await loadContent(body.spaceId, body.pluginId)).find(
      (content) => content.id === body.contentId,
    )
    if (!item) return apiError('not_found', '内容不存在', 404)
    await appendSiteAudit({
      actor: user.username,
      action: 'content.unmask',
      targetType: 'content',
      targetId: item.id,
      meta: { spaceId: body.spaceId, reason: typeof body.reason === 'string' ? body.reason : '' },
    })
    return json({ authorUsername: item.authorUsername })
  } catch (error) {
    if ((error as Error).message === 'invalid_community_id') return apiError('not_found', '内容不存在', 404)
    return apiError('internal_error', '揭开失败', 500)
  }
}

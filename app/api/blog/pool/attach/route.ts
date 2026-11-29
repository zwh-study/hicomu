import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getMembership, getSpaceById } from '../../../../../lib/communities'
import { assertPluginEnabled } from '../../../../../lib/plugins/host'
import { attachBlogsToSpace } from '../../../../../lib/blog-republish'

/** Attach selected blogs from the author's pool to the space they are currently in. */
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

  let body: { targetSpaceId?: unknown; items?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (
    typeof body.targetSpaceId !== 'string' ||
    !Array.isArray(body.items) ||
    body.items.length === 0 ||
    body.items.length > 50 ||
    body.items.some(
      (item) =>
        !item ||
        typeof item !== 'object' ||
        typeof (item as { spaceId?: unknown }).spaceId !== 'string' ||
        typeof (item as { contentId?: unknown }).contentId !== 'string',
    )
  ) {
    return apiError('invalid_input', '缺少字段', 400)
  }

  const target = await getSpaceById(body.targetSpaceId)
  if (!target || target.hiddenAt) return apiError('not_found', '空间不存在', 404)

  if (target.kind === 'home') {
    if (target.ownerUsername !== user.username) return apiError('forbidden', '没有权限', 403)
  } else {
    const membership = await getMembership(target.id, user.username)
    if (!membership) return apiError('forbidden', '没有权限', 403)
  }
  try {
    await assertPluginEnabled(target.id, 'blog')
  } catch {
    return apiError('plugin_disabled', '这个空间没有博客', 409)
  }

  try {
    const result = await attachBlogsToSpace({
      target,
      actor: user,
      items: body.items as Array<{ spaceId: string; contentId: string }>,
    })
    return json({ ok: true, ...result })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError(code, '没有权限', 403)
    return apiError('internal_error', '挂载失败', 500)
  }
}

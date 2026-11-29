import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { getSpaceById } from '../../../../lib/communities'
import { loadContent } from '../../../../lib/content'
import { moveBlogPost } from '../../../../lib/move-blog'

/** Move one of the author's blog posts to their home or another community (v1). */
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

  let body: { fromSpaceId?: unknown; contentId?: unknown; toSpaceId?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (
    typeof body.fromSpaceId !== 'string' ||
    typeof body.contentId !== 'string' ||
    typeof body.toSpaceId !== 'string'
  ) {
    return apiError('invalid_input', '缺少字段', 400)
  }

  try {
    const from = await getSpaceById(body.fromSpaceId)
    const to = await getSpaceById(body.toSpaceId)
    if (!from || !to) return apiError('not_found', '空间不存在', 404)
    const item = (await loadContent(from.id, 'blog')).find((entry) => entry.id === body.contentId)
    if (!item) return apiError('not_found', '内容不存在', 404)

    const created = await moveBlogPost({ from, to, item, actor: user })
    return json({
      content: created,
      destination: {
        id: to.id,
        kind: to.kind,
        slug: to.slug,
        name: to.name,
        href: `${to.kind === 'home' ? '/h' : '/c'}/${to.slug}/blog/${created.id}`,
      },
    })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'same_space') return apiError(code, '已经在目标空间里', 400)
    if (code === 'not_a_blog_post') return apiError(code, '只能移动博客', 400)
    if (code === 'forbidden') return apiError(code, '没有权限', 403)
    if (code === 'destination_not_writable') return apiError(code, '你没有权限搬到那里', 403)
    if (code === 'hidden_content') return apiError(code, '已隐藏的内容不能搬', 409)
    if (code === 'already_moved') return apiError(code, '这篇已经搬过了', 409)
    if (code === 'plugin_disabled' || code === 'unknown_plugin') {
      return apiError('plugin_disabled', '源或目标没有启用博客', 409)
    }
    if (code === 'unsupported_media' || code === 'media_too_large' || code === 'invalid_media') {
      return apiError(code, '图片不合规，搬家失败', 400)
    }
    if (code === 'community_quota') return apiError(code, '目标空间不足', 507)
    if (code === 'invalid_community_id' || code === 'invalid_space') {
      return apiError('not_found', '空间不存在', 404)
    }
    return apiError('internal_error', '搬家失败', 500)
  }
}

import { apiError, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { getSpaceById } from '../../../../lib/communities'
import { listBlogPool } from '../../../../lib/blog-republish'

/**
 * The author's blog pool, shown by the picker inside a space's blog page. It is a folded
 * view of their existing placements, not a separate content library.
 */
export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  const targetSpaceId = new URL(request.url).searchParams.get('targetSpaceId')
  if (!targetSpaceId) return apiError('invalid_input', '缺少空间', 400)
  const target = await getSpaceById(targetSpaceId)
  if (!target || target.hiddenAt) return apiError('not_found', '空间不存在', 404)

  try {
    const items = await listBlogPool({
      author: user,
      targetSpaceId: target.id,
    })
    return json({ items })
  } catch {
    return apiError('internal_error', '博客池读取失败', 500)
  }
}

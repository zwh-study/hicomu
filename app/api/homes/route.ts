import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { createHome } from '../../../lib/communities'
import type { HomeVisibility } from '../../../lib/types'

const HOME_VISIBILITIES = new Set<HomeVisibility>(['self', 'friends', 'public'])

/**
 * Create the signed-in user's home. Homes are not joined, so there is no member route;
 * one per user, and the slug shares the community namespace.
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

  let body: { slug?: unknown; name?: unknown; intro?: unknown; visibility?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (typeof body.slug !== 'string' || !body.slug.trim()) return apiError('invalid_input', '缺少地址', 400)
  if (body.visibility !== undefined && !HOME_VISIBILITIES.has(body.visibility as HomeVisibility)) {
    return apiError('invalid_input', '可见性不合法', 400)
  }

  try {
    const home = await createHome({
      owner: user.username,
      slug: body.slug.trim().toLowerCase(),
      name: typeof body.name === 'string' ? body.name : undefined,
      intro: typeof body.intro === 'string' ? body.intro : undefined,
      visibility: body.visibility as HomeVisibility | undefined,
    })
    return json({ home }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_slug' || code === 'invalid_name') return apiError(code, '地址或名字不合规', 400)
    if (code === 'slug_taken') return apiError(code, '这个地址已被占用', 409)
    if (code === 'home_exists') return apiError(code, '你已经有自己的家了', 409)
    return apiError('internal_error', '创建失败', 500)
  }
}

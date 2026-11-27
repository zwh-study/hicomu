import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { leaveCommunity } from '../../../../../lib/communities'

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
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

  const { id } = await context.params

  try {
    await leaveCommunity(id, user.username)
    return json({ ok: true })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    if (code === 'owner_must_transfer') return apiError(code, '站长需先转让', 409)
    if (code === 'not_a_member') return apiError(code, '不是成员', 409)
    return apiError('internal_error', '退出失败', 500)
  }
}

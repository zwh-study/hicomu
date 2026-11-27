import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'

/**
 * Sets the "last visited community" cookie. We write the `Set-Cookie` header directly
 * rather than going through `cookies()` so the handler stays trivially testable with a
 * plain Request object.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  try {
    await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  let body: { communityId?: string }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (typeof body.communityId !== 'string' || !body.communityId) {
    return apiError('invalid_input', '缺少社区 id', 400)
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      'content-type': 'application/json',
      'set-cookie': `hicomu_current_community=${encodeURIComponent(body.communityId)}; Path=/; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`,
    },
  })
}

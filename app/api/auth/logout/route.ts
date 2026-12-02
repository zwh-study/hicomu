import { apiError, assertSameOrigin } from '../../../../lib/http'
import { clearSessionCookie } from '../../../../lib/session'

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }
  return new Response(null, { status: 204, headers: { 'set-cookie': clearSessionCookie(request) } })
}

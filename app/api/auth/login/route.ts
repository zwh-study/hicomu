import { publicUser } from '../../../../lib/users'
import { apiError, assertSameOrigin } from '../../../../lib/http'
import { sessionCookie } from '../../../../lib/session'
import { loginWithPassword } from '../../../../lib/login-flow'

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  let body: { username?: string; password?: string }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (
    typeof body.username !== 'string' ||
    typeof body.password !== 'string' ||
    !body.username ||
    !body.password
  ) {
    return apiError('invalid_input', '缺少字段', 400)
  }

  const result = await loginWithPassword(request, body.username, body.password)
  if (!result.ok) {
    return new Response(JSON.stringify({ error: result.code, message: result.message }), {
      status: result.status,
      headers: {
        'content-type': 'application/json',
        ...(result.retryAfter ? { 'retry-after': String(result.retryAfter) } : {}),
      },
    })
  }

  return new Response(JSON.stringify({ user: publicUser(result.user) }), {
    headers: { 'content-type': 'application/json', 'set-cookie': sessionCookie(result.user.username, request) },
  })
}

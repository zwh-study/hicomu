import { authenticate, publicUser } from '../../../../lib/users'
import { apiError, assertSameOrigin } from '../../../../lib/http'
import { sessionCookie } from '../../../../lib/session'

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

  if (!body.username || !body.password) return apiError('invalid_input', '缺少字段', 400)

  try {
    const user = await authenticate(body.username, body.password)
    if (!user) return apiError('invalid_credentials', '用户名或密码错误', 401)
    return new Response(JSON.stringify({ user: publicUser(user) }), {
      headers: { 'content-type': 'application/json', 'set-cookie': sessionCookie(user.username) },
    })
  } catch {
    return apiError('internal_error', '登录失败', 500)
  }
}

import { authenticateLogin, publicUser } from '../../../../lib/users'
import { apiError, assertSameOrigin } from '../../../../lib/http'
import { sessionCookie } from '../../../../lib/session'
import {
  attemptKey,
  clearFailures,
  clientIp,
  recordFailure,
  throttledFor,
} from '../../../../lib/login-attempts'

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

  const key = attemptKey(clientIp(request), body.username)

  // Checked BEFORE authenticate(), so a throttled caller cannot make us do the scrypt work.
  const wait = await throttledFor(key)
  if (wait > 0) {
    return new Response(
      JSON.stringify({
        error: 'too_many_attempts',
        message: `尝试次数过多，请 ${Math.ceil(wait / 60)} 分钟后再试`,
      }),
      {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': String(wait) },
      },
    )
  }

  try {
    const result = await authenticateLogin(body.username, body.password)
    if (result.status === 'ambiguous') {
      await recordFailure(key)
      return apiError('ambiguous_login', '用户名重名，请用 HC号登录', 409)
    }
    if (result.status !== 'ok') {
      await recordFailure(key)
      return apiError('invalid_credentials', 'HC号/用户名或密码错误', 401)
    }
    // A good password clears the bucket: someone who mistyped earlier is not left one
    // slip away from a lockout.
    await clearFailures(key)
    return new Response(JSON.stringify({ user: publicUser(result.user) }), {
      headers: { 'content-type': 'application/json', 'set-cookie': sessionCookie(result.user.username) },
    })
  } catch {
    return apiError('internal_error', '登录失败', 500)
  }
}

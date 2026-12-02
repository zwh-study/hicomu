import { authenticateLogin } from './users'
import {
  attemptKey,
  clearFailures,
  clientIp,
  recordFailure,
  throttledFor,
} from './login-attempts'
import type { User } from './types'

export type LoginFlowResult =
  | { ok: true; user: User }
  | { ok: false; status: number; code: string; message: string; retryAfter?: number }

/**
 * The password check shared by the JSON API and the server-side form fallback.
 *
 * The form fallback exists because a phone browser (or an embedded WebView) can fail to
 * hydrate the client bundle. In that state the login form is a plain HTML form: pressing
 * the button submits natively. Without a server route that accepts it, the page just
 * reloads and clears the fields, which looks like "login is broken".
 */
export async function loginWithPassword(
  request: Request,
  username: string,
  password: string,
): Promise<LoginFlowResult> {
  if (!username || !password) {
    return { ok: false, status: 400, code: 'invalid_input', message: '缺少字段' }
  }

  const key = attemptKey(clientIp(request), username)

  // Checked BEFORE authenticate(), so a throttled caller cannot make us do the scrypt work.
  const wait = await throttledFor(key)
  if (wait > 0) {
    return {
      ok: false,
      status: 429,
      code: 'too_many_attempts',
      message: `尝试次数过多，请 ${Math.ceil(wait / 60)} 分钟后再试`,
      retryAfter: wait,
    }
  }

  try {
    const result = await authenticateLogin(username, password)
    if (result.status === 'ambiguous') {
      await recordFailure(key)
      return { ok: false, status: 409, code: 'ambiguous_login', message: '用户名重名，请用 HC号登录' }
    }
    if (result.status !== 'ok') {
      await recordFailure(key)
      return { ok: false, status: 401, code: 'invalid_credentials', message: 'HC号/用户名或密码错误' }
    }
    // A good password clears the bucket: someone who mistyped earlier is not left one
    // slip away from a lockout.
    await clearFailures(key)
    return { ok: true, user: result.user }
  } catch {
    return { ok: false, status: 500, code: 'internal_error', message: '登录失败' }
  }
}

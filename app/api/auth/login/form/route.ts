import { assertSameOrigin } from '../../../../../lib/http'
import { loginWithPassword } from '../../../../../lib/login-flow'
import { sessionCookie } from '../../../../../lib/session'

/**
 * Server-side fallback for the login form.
 *
 * With JavaScript this route is never used: the client handler calls POST /api/auth/login
 * and keeps the page in place. Without hydration (old phone WebView, blocked bundle, tap
 * before React attaches), the form submits natively here, so the credentials can still
 * become a real session instead of reloading `/login` with the fields wiped.
 */
function backToLogin(code: string, username: string): Response {
  // Keep the redirect relative: `request.url` inside Next is the server's own
  // `localhost:<port>`, not the LAN address the phone used to reach us.
  const params = new URLSearchParams({ error: code })
  if (username) params.set('u', username)
  return new Response(null, { status: 303, headers: { location: `/login?${params.toString()}` } })
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return backToLogin('forbidden_origin', '')
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return backToLogin('invalid_input', '')
  }

  const rawUsername = form.get('username')
  const rawPassword = form.get('password')
  const username = typeof rawUsername === 'string' ? rawUsername.trim() : ''
  const password = typeof rawPassword === 'string' ? rawPassword : ''
  if (!username || !password) return backToLogin('invalid_input', username)

  const result = await loginWithPassword(request, username, password)
  if (!result.ok) return backToLogin(result.code, username)

  return new Response(null, {
    status: 303,
    headers: { location: '/communities', 'set-cookie': sessionCookie(result.user.username, request) },
  })
}

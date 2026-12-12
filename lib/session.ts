import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { verifySession, signSession } from './auth'
import { findUser, touchLastSeen } from './users'
import type { User } from './types'

export const COOKIE_NAME = 'hicomu_session'

export function parseCookie(header: string | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    const raw = part.slice(index + 1).trim()
    let value: string
    try {
      value = decodeURIComponent(raw)
    } catch {
      // A crafted header (e.g. `%ZZ`) must look like an absent cookie, not a 500.
      continue
    }
    out[part.slice(0, index).trim()] = value
  }
  return out
}

export async function userFromRequest(request: Request): Promise<User | null> {
  const token = parseCookie(request.headers.get('cookie'))[COOKIE_NAME]
  if (!token) return null
  const username = verifySession(token)
  if (!username) return null
  const user = await findUser(username)
  if (user) await touchLastSeen(user.username)
  return user
}

export async function requireUserFromRequest(request: Request): Promise<User> {
  const user = await userFromRequest(request)
  if (!user) throw new Error('unauthorized')
  return user
}

/** Cookie lookup without redirecting: public pages need to know whether a viewer exists. */
export async function optionalUser(): Promise<User | null> {
  const store = await cookies()
  const token = store.get(COOKIE_NAME)?.value
  const username = token ? verifySession(token) : null
  return username ? findUser(username) : null
}

export async function requireUser(): Promise<User> {
  const user = await optionalUser()
  // Guests go to the site home instead of a bare login page; the home carries the
  // login/register entry. Only explicit logout lands on /login.
  if (!user) redirect('/communities')
  await touchLastSeen(user.username)
  return user
}

/**
 * `Secure` must follow the protocol the browser actually used, not NODE_ENV.
 *
 * A `Secure` cookie sent over plain HTTP is silently dropped, and the user then sees
 * "login succeeded" followed by "not signed in" on the next page — impossible to fix
 * from the UI. Production is not a promise of TLS: the preview runs on the LAN, and the
 * server may be reached as `http://<ip>:3000`.
 *
 * `x-forwarded-proto` is honoured when a proxy sets it. A client forging `https` over a
 * plain connection only makes its own cookie unusable, so this is not a trust decision.
 * `HICOMU_INSECURE_COOKIES=1` still forces the flag off (existing deployments/tests).
 */
function requestIsHttps(request: Request): boolean {
  const forwarded = request.headers.get('x-forwarded-proto')
  if (forwarded) return forwarded.split(',')[0]?.trim().toLowerCase() === 'https'
  try {
    return new URL(request.url).protocol === 'https:'
  } catch {
    return false
  }
}

function secureFlag(request?: Request): string {
  if (process.env.HICOMU_INSECURE_COOKIES === '1') return ''
  if (request) return requestIsHttps(request) ? '; Secure' : ''
  // Callers without a request (tests, scripts) keep the old production default.
  return process.env.NODE_ENV === 'production' ? '; Secure' : ''
}

function sameSiteFlag(request?: Request, isSecure = false): string {
  if (!isSecure || !request) return 'SameSite=Lax'
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').toLowerCase()
  const fetchDest = (request.headers.get('sec-fetch-dest') || '').toLowerCase()
  const fetchSite = (request.headers.get('sec-fetch-site') || '').toLowerCase()
  if (host.endsWith('.run.app') || fetchDest === 'iframe' || fetchSite === 'cross-site') {
    return 'SameSite=None'
  }
  return 'SameSite=Lax'
}

export function sessionCookie(username: string, request?: Request): string {
  const maxAge = 30 * 24 * 60 * 60
  const secure = secureFlag(request)
  const sameSite = sameSiteFlag(request, Boolean(secure))
  return `${COOKIE_NAME}=${encodeURIComponent(signSession(username))}; Path=/; HttpOnly; ${sameSite}; Max-Age=${maxAge}${secure}`
}

export function clearSessionCookie(request?: Request): string {
  const secure = secureFlag(request)
  const sameSite = sameSiteFlag(request, Boolean(secure))
  return `${COOKIE_NAME}=; Path=/; HttpOnly; ${sameSite}; Max-Age=0${secure}`
}

export function currentCommunityCookie(spaceId: string, request?: Request): string {
  const maxAge = 30 * 24 * 60 * 60
  const secure = secureFlag(request)
  const sameSite = sameSiteFlag(request, Boolean(secure))
  return `hicomu_current_community=${encodeURIComponent(spaceId)}; Path=/; ${sameSite}; Max-Age=${maxAge}${secure}`
}

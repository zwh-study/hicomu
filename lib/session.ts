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

// `Secure` unless explicitly disabled for a plain-HTTP LAN deployment
// (`HICOMU_INSECURE_COOKIES=1`); production defaults to Secure.
function secureFlag(): string {
  if (process.env.HICOMU_INSECURE_COOKIES === '1') return ''
  if (process.env.NODE_ENV === 'production') return '; Secure'
  return ''
}

export function sessionCookie(username: string): string {
  const maxAge = 30 * 24 * 60 * 60
  return `${COOKIE_NAME}=${encodeURIComponent(signSession(username))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag()}`
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag()}`
}

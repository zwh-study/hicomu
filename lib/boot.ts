import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { sessionSecret } from './auth'

const globalForBoot = globalThis as typeof globalThis & {
  __hicomuBootId?: string
  __hicomuRestartAt?: number | null
}

/**
 * Unique identifier for the current Node.js server process lifetime.
 * Changes whenever the site restarts so online clients can show a refresh countdown.
 */
export const SERVER_BOOT_ID: string = (globalForBoot.__hicomuBootId ??= randomUUID())

export function scheduleRestartNotice(seconds = 10): number {
  const clamped = Math.max(1, Math.min(300, Math.round(seconds)))
  const targetAt = Date.now() + clamped * 1000
  globalForBoot.__hicomuRestartAt = targetAt
  return clamped
}

export function getPendingRestartSeconds(now = Date.now()): number | null {
  const targetAt = globalForBoot.__hicomuRestartAt
  if (typeof targetAt !== 'number') return null
  const remainingMs = targetAt - now
  if (remainingMs < -5000) {
    globalForBoot.__hicomuRestartAt = null
    return null
  }
  return Math.max(0, Math.ceil(remainingMs / 1000))
}

export function expectedDeployToken(): string {
  return createHmac('sha256', sessionSecret()).update('deploy:restart').digest('hex')
}

export function isValidDeployToken(token: string): boolean {
  if (!token) return false
  const expected = expectedDeployToken()
  const a = Buffer.from(token, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

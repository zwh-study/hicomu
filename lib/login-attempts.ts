import { promises as fs } from 'node:fs'
import { dirname } from 'node:path'
import { appendJsonl, readJsonl } from './store'
import { p } from './paths'

/**
 * Login attempt throttling.
 *
 * The threat this really addresses is not password guessing — scrypt plus an 8-character
 * floor already makes that expensive. It is the CPU amplifier: every attempt burns a
 * scrypt derivation, so an unthrottled endpoint lets anyone make us do expensive work for
 * free. A secondary benefit is that a leaked password list becomes far less useful.
 *
 * Counted per (IP, username): one noisy neighbour cannot lock out a user, and one IP
 * spraying many usernames still trips its own buckets.
 *
 * Timings are deliberately generous — this is a small friends-and-family site, and a
 * lockout that punishes a fumbled password is worse than the attack it prevents.
 */

/** Failures inside this window count toward the limit. */
export const WINDOW_MS = 10 * 60 * 1000
/** How many failures are allowed inside one window. */
export const MAX_FAILURES = 5
/** Cap on the on-disk log. */
const MAX_RECORDS = 5_000

type AttemptRecord = { key: string; at: number }

/**
 * Build the bucket key. The username is case-folded so `Alice` and `alice` cannot double
 * an attacker's budget; `authenticate` itself is case-sensitive, so folding here only
 * ever makes the limit stricter, never looser.
 */
export function attemptKey(ip: string, username: string): string {
  return `${ip || 'unknown'}|${username.trim().toLowerCase().slice(0, 64)}`
}

/**
 * The caller's address. `x-forwarded-for` is read only when the deployment says it is
 * behind a proxy — otherwise the header is attacker-controlled and a rotating value
 * would defeat the whole limit, so we fall back to a single shared bucket.
 */
export function clientIp(request: Request): string {
  if (process.env.HICOMU_TRUST_PROXY !== '1') return ''
  const forwarded = request.headers.get('x-forwarded-for')
  return forwarded ? forwarded.split(',')[0].trim().slice(0, 64) : ''
}

/**
 * How many seconds this bucket must wait, or 0 if it may proceed.
 *
 * Reads the log instead of keeping an in-memory table, so restarting the process is not
 * a way to reset the counter.
 */
export async function throttledFor(key: string, now = Date.now()): Promise<number> {
  const cutoff = now - WINDOW_MS
  const recent = (await readJsonl<AttemptRecord>(p.loginAttempts())).filter(
    (row) => row.key === key && row.at > cutoff,
  )
  if (recent.length < MAX_FAILURES) return 0
  const oldest = Math.min(...recent.map((row) => row.at))
  return Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000))
}

/** Record one failed attempt (append-only, so concurrent failures cannot race). */
export async function recordFailure(key: string, now = Date.now()): Promise<void> {
  await appendJsonl(p.loginAttempts(), { key, at: now } satisfies AttemptRecord)
  const all = await readJsonl<AttemptRecord>(p.loginAttempts())
  if (all.length > MAX_RECORDS) {
    const cutoff = now - WINDOW_MS
    await rewrite(all.filter((row) => row.at > cutoff).slice(-MAX_RECORDS))
  }
}

/** Forget a bucket after a successful login, so ordinary users never accrue toward a lockout. */
export async function clearFailures(key: string): Promise<void> {
  const all = await readJsonl<AttemptRecord>(p.loginAttempts())
  const kept = all.filter((row) => row.key !== key)
  if (kept.length !== all.length) await rewrite(kept)
}

async function rewrite(rows: AttemptRecord[]): Promise<void> {
  const file = p.loginAttempts()
  await fs.mkdir(dirname(file), { recursive: true })
  const text = rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '')
  await fs.writeFile(file, text, 'utf8')
}

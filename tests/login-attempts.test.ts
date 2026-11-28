import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  attemptKey,
  clearFailures,
  clientIp,
  MAX_FAILURES,
  recordFailure,
  throttledFor,
  WINDOW_MS,
} from '../lib/login-attempts'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-login-'))
  process.env.HICOMU_DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  delete process.env.HICOMU_TRUST_PROXY
  await rm(dir, { recursive: true, force: true })
})

function req(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/auth/login', { method: 'POST', headers })
}

describe('login attempts', () => {
  it('does not throttle before the limit', async () => {
    const key = attemptKey('', 'alice')
    for (let i = 0; i < MAX_FAILURES - 1; i++) await recordFailure(key)
    expect(await throttledFor(key)).toBe(0)
  })

  it('throttles at the limit and reports a wait in seconds', async () => {
    const key = attemptKey('', 'alice')
    for (let i = 0; i < MAX_FAILURES; i++) await recordFailure(key)
    const wait = await throttledFor(key)
    expect(wait).toBeGreaterThan(0)
    expect(wait).toBeLessThanOrEqual(WINDOW_MS / 1000)
  })

  it('lets the bucket expire once the window passes', async () => {
    const key = attemptKey('', 'alice')
    const start = Date.now()
    for (let i = 0; i < MAX_FAILURES; i++) await recordFailure(key, start)
    expect(await throttledFor(key, start + WINDOW_MS + 1000)).toBe(0)
  })

  it('keeps buckets separate per username and per ip', async () => {
    await recordFailure(attemptKey('1.2.3.4', 'alice'))
    for (let i = 1; i < MAX_FAILURES; i++) await recordFailure(attemptKey('1.2.3.4', 'alice'))
    expect(await throttledFor(attemptKey('1.2.3.4', 'alice'))).toBeGreaterThan(0)
    expect(await throttledFor(attemptKey('1.2.3.4', 'bob'))).toBe(0)
    expect(await throttledFor(attemptKey('5.6.7.8', 'alice'))).toBe(0)
  })

  it('treats the username case-insensitively so casing cannot double the budget', () => {
    expect(attemptKey('', 'Alice')).toBe(attemptKey('', 'alice'))
    expect(attemptKey('', '  ALICE ')).toBe(attemptKey('', 'alice'))
  })

  it('clears a bucket after a successful login', async () => {
    const key = attemptKey('', 'alice')
    for (let i = 0; i < MAX_FAILURES; i++) await recordFailure(key)
    expect(await throttledFor(key)).toBeGreaterThan(0)
    await clearFailures(key)
    expect(await throttledFor(key)).toBe(0)
  })

  it('ignores x-forwarded-for unless explicitly trusted', () => {
    process.env.HICOMU_TRUST_PROXY = undefined as unknown as string
    delete process.env.HICOMU_TRUST_PROXY
    expect(clientIp(req({ 'x-forwarded-for': '9.9.9.9' }))).toBe('')

    process.env.HICOMU_TRUST_PROXY = '1'
    expect(clientIp(req({ 'x-forwarded-for': '9.9.9.9, 10.0.0.1' }))).toBe('9.9.9.9')
    expect(clientIp(req())).toBe('')
  })
})

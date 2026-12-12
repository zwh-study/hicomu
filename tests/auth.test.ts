import { afterEach, describe, expect, it } from 'vitest'
import { hashPassword, signSession, verifyPassword, verifySession } from '../lib/auth'
import { clearSessionCookie, sessionCookie } from '../lib/session'

describe('auth', () => {
  it('hashes and verifies passwords', () => {
    const { hash, salt } = hashPassword('correct horse battery')
    expect(verifyPassword('correct horse battery', salt, hash)).toBe(true)
    expect(verifyPassword('wrong password', salt, hash)).toBe(false)
  })

  it('signs and verifies sessions', () => {
    const token = signSession('alice', 1000)
    expect(verifySession(token, 1001)).toBe('alice')
    expect(verifySession(token + 'x', 1001)).toBeNull()
    expect(verifySession(token, 1000 + 31 * 24 * 3600 * 1000)).toBeNull()
  })
})

describe('session cookie Secure flag', () => {
  const original = process.env.HICOMU_INSECURE_COOKIES
  const http = new Request('http://192.168.1.5:3000/api/auth/login')
  const https = new Request('https://comu.example/api/auth/login')

  afterEach(() => {
    if (original === undefined) delete process.env.HICOMU_INSECURE_COOKIES
    else process.env.HICOMU_INSECURE_COOKIES = original
  })

  it('omits Secure on plain HTTP so the browser keeps the cookie', () => {
    delete process.env.HICOMU_INSECURE_COOKIES
    expect(sessionCookie('alice', http)).not.toContain('Secure')
    expect(clearSessionCookie(http)).not.toContain('Secure')
  })

  it('adds Secure on HTTPS', () => {
    delete process.env.HICOMU_INSECURE_COOKIES
    expect(sessionCookie('alice', https)).toContain('Secure')
    expect(clearSessionCookie(https)).toContain('Secure')
  })

  it('honours x-forwarded-proto from a TLS-terminating proxy', () => {
    delete process.env.HICOMU_INSECURE_COOKIES
    const proxied = new Request('http://127.0.0.1:3000/api/auth/login', {
      headers: { 'x-forwarded-proto': 'https' },
    })
    expect(sessionCookie('alice', proxied)).toContain('Secure')
  })

  it('keeps the explicit insecure override for old HTTP deployments', () => {
    process.env.HICOMU_INSECURE_COOKIES = '1'
    expect(sessionCookie('alice', https)).not.toContain('Secure')
  })
})

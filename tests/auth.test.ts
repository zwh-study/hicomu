import { describe, expect, it } from 'vitest'
import { hashPassword, signSession, verifyPassword, verifySession } from '../lib/auth'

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

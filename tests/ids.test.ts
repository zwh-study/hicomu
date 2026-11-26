import { describe, expect, it } from 'vitest'
import { id, shortCode } from '../lib/ids'

describe('ids', () => {
  it('generates unique uuids', () => {
    expect(id()).not.toBe(id())
  })

  it('generates fixed-length unambiguous codes', () => {
    const code = shortCode(8)
    expect(code).toHaveLength(8)
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]+$/)
  })
})

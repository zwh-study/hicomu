import { describe, expect, it } from 'vitest'
import { AVATAR_IMAGE_BUDGET, CHAT_IMAGE_BUDGET, nextCompressionStep } from '../lib/image-compress'

describe('nextCompressionStep', () => {
  it('shrinks the long edge before touching quality', () => {
    const next = nextCompressionStep(2000, 0.85, CHAT_IMAGE_BUDGET)
    expect(next?.maxDim).toBeLessThan(2000)
    expect(next?.quality).toBe(0.85)
  })

  it('lowers quality only after the dimension floor is reached', () => {
    const next = nextCompressionStep(CHAT_IMAGE_BUDGET.minDim, 0.85, CHAT_IMAGE_BUDGET)
    expect(next).toEqual({ maxDim: CHAT_IMAGE_BUDGET.minDim, quality: 0.75 })
  })

  it('never drops quality below the floor and eventually gives up', () => {
    expect(nextCompressionStep(CHAT_IMAGE_BUDGET.minDim, CHAT_IMAGE_BUDGET.minQuality, CHAT_IMAGE_BUDGET)).toBeNull()
    const atFloor = nextCompressionStep(CHAT_IMAGE_BUDGET.minDim, 0.61, CHAT_IMAGE_BUDGET)
    expect(atFloor?.quality).toBe(CHAT_IMAGE_BUDGET.minQuality)
  })

  it('never shrinks below the dimension floor', () => {
    const next = nextCompressionStep(CHAT_IMAGE_BUDGET.minDim + 1, 0.85, CHAT_IMAGE_BUDGET)
    expect(next?.maxDim).toBe(CHAT_IMAGE_BUDGET.minDim)
  })

  it('uses the smaller avatar budget', () => {
    const next = nextCompressionStep(512, 0.85, AVATAR_IMAGE_BUDGET)
    expect(next).toEqual({ maxDim: 384, quality: 0.85 })
  })
})

'use client'

import { useEffect, type RefObject } from 'react'

/**
 * Grow a textarea to fit its content, capped by CSS max-height (past which it scrolls).
 *
 * CSS `field-sizing: content` does this natively but shipped only in Chrome 123+; the
 * user's browser may not have it. This is the classic JS fallback: reset the height, ask
 * the element how tall it wants to be, set that. Runs on value change and once on mount.
 */
export function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [ref, value])
}

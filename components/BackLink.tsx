'use client'

import { useRouter } from 'next/navigation'
import { readNavDepth, writeNavDepth } from '@/lib/nav-depth'

/**
 * "Go back one level" — which is NOT "go to the list page".
 *
 * Opening a conversation from the inbox and pressing back should land on the inbox;
 * arriving from a community page should land there. A hard-coded link can only ever be
 * right for one of those.
 *
 * The decision uses the app's own navigation counter (see lib/nav-depth) rather than
 * `history.length`, which lies for a tab we were opened into, and rather than counting
 * renders, which Next's prefetching would inflate.
 */
export function BackLink({ fallback, label }: { fallback: string; label: string }) {
  const router = useRouter()

  return (
    <button
      type="button"
      className="hc-back"
      onClick={() => {
        const depth = readNavDepth()
        if (depth > 1) {
          writeNavDepth(depth - 1)
          router.back()
        } else {
          writeNavDepth(0)
          router.push(fallback)
        }
      }}
    >
      ← {label}
    </button>
  )
}

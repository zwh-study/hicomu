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
export function BackLink({ fallback }: { fallback: string }) {
  const router = useRouter()

  return (
    <button
      type="button"
      className="hc-back"
      aria-label="返回"
      onClick={() => {
        const depth = readNavDepth()
        // depth counts in-app link clicks. Even one click means a real app page is
        // behind us, so Back uses history; the fallback is only for a tab opened
        // directly on a deep page with no in-app history at all.
        if (depth > 0) {
          writeNavDepth(depth - 1)
          router.back()
        } else {
          writeNavDepth(0)
          router.push(fallback)
        }
      }}
    >
      <span className="hc-back-arrow" aria-hidden="true">
        ←
      </span>
      <span className="hc-back-label">返回</span>
    </button>
  )
}

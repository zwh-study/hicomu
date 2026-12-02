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
 *
 * `label` is the contextual destination ("博客", the space's name), not the action. A
 * plain `<Link>` pointing at the parent would PUSH a second copy of it, so the parent's
 * own Back would land on this page again — the home → write → back → back loop.
 */
export function BackLink({ fallback, label = '返回' }: { fallback: string; label?: string }) {
  const router = useRouter()

  return (
    <button
      type="button"
      className="hc-back"
      aria-label={label === '返回' ? '返回' : `返回：${label}`}
      onClick={() => {
        const depth = readNavDepth()
        // depth counts in-app link clicks. Even one click means a real app page is
        // behind us, so Back uses history; the fallback is only for a tab opened
        // directly on a deep page with no in-app history at all.
        //
        // Do NOT decrement here: the popstate listener in NavCounter owns that, so
        // router.back(), the phone's back button, and history traversal stay in sync.
        if (depth > 0) {
          const before = window.location.pathname + window.location.search
          router.back()
          // A duplicated tab can inherit `hc-nav-depth` without inheriting history:
          // router.back() then silently does nothing, which looks like a dead button.
          // If the URL did not move, replace the deep page with the fallback.
          window.setTimeout(() => {
            if (window.location.pathname + window.location.search !== before) return
            writeNavDepth(0)
            router.replace(fallback)
          }, 600)
        } else {
          writeNavDepth(0)
          router.push(fallback)
        }
      }}
    >
      <span className="hc-back-arrow" aria-hidden="true">
        ←
      </span>
      <span className="hc-back-label">{label}</span>
    </button>
  )
}

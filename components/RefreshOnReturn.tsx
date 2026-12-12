'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'

/**
 * Browser back/forward is served from Next's client cache: the destination arrives with
 * the RSC payload from its first visit, not its current data. Server-rendered pages
 * without their own polling therefore come back stale — a community blog can be missing
 * a post that was published while the reader was on another page.
 *
 * On a history traversal, wait until the destination route has actually committed (the
 * effect below runs after `pathname` changes), then ask the router for one fresh server
 * render. Ordinary link navigation is untouched.
 *
 * This is a complement to per-surface polling, not a replacement: chat still merges its
 * live window, and the inbox still receives SSE snapshots.
 */
export function RefreshOnReturn() {
  const router = useRouter()
  const pathname = usePathname() || ''
  /** Set by popstate; consumed once the new route's hooks have committed. */
  const traversed = useRef(false)

  useEffect(() => {
    let clearTraversal = 0
    const onPopState = () => {
      traversed.current = true
      // A history move that only changes the hash/search does not change `pathname`;
      // drop the pending flag rather than letting it leak into the next normal link.
      window.clearTimeout(clearTraversal)
      clearTraversal = window.setTimeout(() => {
        traversed.current = false
      }, 2000)
    }
    // A full-document back from the browser's bfcache keeps the old JS/DOM and does not
    // change the pathname, so a route-effect cannot fire; refresh directly instead.
    // Next's client-side transitions do not fire pageshow at all.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) router.refresh()
    }
    window.addEventListener('popstate', onPopState)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.clearTimeout(clearTraversal)
      window.removeEventListener('popstate', onPopState)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [router])

  useEffect(() => {
    if (!traversed.current) return
    traversed.current = false
    router.refresh()
  }, [pathname, router])

  return null
}

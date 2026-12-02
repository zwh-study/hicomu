'use client'

import { useEffect } from 'react'
import { bumpNavDepth, readNavDepth, writeNavDepth } from '@/lib/nav-depth'

/**
 * Counts in-app navigation from a SERVER component's links.
 *
 * A server component cannot pass an `onClick` (Next refuses the render outright), so the
 * click has to be observed from the client. This attaches one capture-phase listener and
 * bumps the depth counter for any click that lands on a link to another page in the app
 * — no per-link wiring, and it keeps working for links added later.
 *
 * Only `http(s)` links to our own origin count: an external link or a `#hash` does not
 * add a page to go back through.
 */
export function NavCounter() {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      // Let the browser handle modifier-clicks (new tab, download) without counting them.
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

      const anchor = (event.target as Element | null)?.closest('a')
      if (!anchor) return
      const href = anchor.getAttribute('href')
      if (!href || href.startsWith('#')) return
      let url: URL
      try {
        url = new URL(href, window.location.href)
      } catch {
        return
      }
      if (url.origin !== window.location.origin) return
      // Same page (a query change only) is not a new level.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      bumpNavDepth()
    }

    /**
     * A history traversal (phone back button, browser back, or BackLink's router.back())
     * moves one level out. Keep the counter in sync here rather than in BackLink, so a
     * browser-initiated back cannot leave the counter one level too deep — which made the
     * next BackLink overshoot or do nothing.
     */
    function onPopState() {
      const depth = readNavDepth()
      if (depth > 0) writeNavDepth(depth - 1)
    }

    document.addEventListener('click', onClick, true)
    window.addEventListener('popstate', onPopState)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('popstate', onPopState)
    }
  }, [])

  return null
}

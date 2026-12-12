'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Loads the next slice when the sentinel scrolls into view.
 *
 * The next slice is the same server route with a larger `limit`, fetched with
 * `router.replace(..., { scroll: false })`. The app scrolls inside `.hc-main`, not the
 * window, so replacing the RSC payload keeps the reader's position; the list simply
 * grows. A new `currentLimit` prop resets the latch so the next sentinel can fire.
 *
 * Deliberately no API endpoint: the server page already knows the filters, the viewer's
 * visibility rules, likes and comment counts. Reusing it means a loaded page and a
 * refreshed page render exactly the same rows.
 */
export function InfiniteScroll({
  nextHref,
  currentLimit,
}: {
  /** The same page with a larger `limit`; built by the server component. */
  nextHref: string
  /** The limit the current server render used; changes reset the loading latch. */
  currentLimit: number
}) {
  const router = useRouter()
  const sentinel = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setLoading(false)
  }, [currentLimit])

  useEffect(() => {
    const node = sentinel.current
    if (!node || loading) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        setLoading(true)
        router.replace(nextHref, { scroll: false })
      },
      // Start a little before the bottom so the next rows are usually ready by the time
      // the reader gets there.
      { rootMargin: '300px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [loading, nextHref, router])

  return (
    <div ref={sentinel} className="hc-infinite-sentinel" aria-live="polite">
      <span className="hc-hint">{loading ? '加载中…' : '继续下滑加载更多'}</span>
    </div>
  )
}

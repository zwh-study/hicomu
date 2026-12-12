'use client'

import { useEffect, useState } from 'react'

export interface BlogOutlineItem {
  id: string
  level: number
  text: string
}

/**
 * Reading outline for a blog article. Desktop uses the empty space beside the article;
 * on narrow screens the same list becomes a floating ball that opens a sheet. Jumps are
 * plain anchors into the heading ids emitted by the Markdown renderer, so they work even
 * before hydration.
 */
export function BlogOutline({ items }: { items: BlogOutlineItem[] }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('')
  /**
   * Desktop gutter placement. Measured from the real elements rather than assumed
   * widths: the article is centred, so how much empty space exists to its left depends
   * on the rail, the main column and the viewport. `hidden` when that space is not wide
   * enough for the outline (a small desktop window must not overlap the rail).
   */
  const [gutter, setGutter] = useState<{ left: number } | 'hidden' | null>(null)

  useEffect(() => {
    const update = () => {
      const main = document.querySelector<HTMLElement>('.hc-main')
      const article = document.querySelector<HTMLElement>('.hc-blog-article-layout')
      const side = document.querySelector<HTMLElement>('.hc-side')
      if (!article) return
      const articleLeft = article.getBoundingClientRect().left
      const railRight = side && getComputedStyle(side).display !== 'none'
        ? side.getBoundingClientRect().right
        : 0
      // Need 180px of empty gutter with a small breathing gap on both sides; put the
      // outline as far right as fits, leaving 16px to the article.
      const left = Math.min(articleLeft - 196, articleLeft - 16 - 180)
      if (articleLeft - railRight < 180 + 16) {
        setGutter('hidden')
        return
      }
      setGutter({ left })
    }
    update()
    const app = document.querySelector<HTMLElement>('.hc-app')
    // Container queries resize with the frame (embedded iframes), not just the window.
    const observer = app ? new ResizeObserver(update) : null
    if (app && observer) observer.observe(app)
    window.addEventListener('resize', update)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  useEffect(() => {
    if (items.length === 0) return
    const main = document.querySelector<HTMLElement>('.hc-main')
    if (!main) return
    let raf = 0
    const measure = () => {
      const mainTop = main.getBoundingClientRect().top
      let current = ''
      for (const item of items) {
        const node = document.getElementById(item.id)
        if (!node) continue
        if (node.getBoundingClientRect().top - mainTop <= 80) current = item.id
        else break
      }
      setActive(current)
    }
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        measure()
      })
    }
    measure()
    main.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (raf) cancelAnimationFrame(raf)
      main.removeEventListener('scroll', onScroll)
    }
  }, [items])

  if (items.length === 0) return null

  const list = (
    <nav className="hc-outline-list" aria-label="文章目录">
      {items.map((item) => (
        <a
          key={item.id}
          className={`hc-outline-item hc-outline-l${Math.min(item.level, 3)}${active === item.id ? ' hc-outline-active' : ''}`}
          href={`#${item.id}`}
          onClick={() => setOpen(false)}
          title={item.text}
        >
          {item.text}
        </a>
      ))}
    </nav>
  )

  return (
    <>
      <aside
        className="hc-outline-side"
        aria-label="大纲"
        data-placed={gutter !== null && gutter !== 'hidden' ? 'true' : 'false'}
        style={gutter !== null && gutter !== 'hidden' ? { left: `${gutter.left}px` } : undefined}
      >
        <div className="hc-outline-title">大纲</div>
        {list}
      </aside>

      <button
        type="button"
        className="hc-outline-fab"
        aria-label="文章目录"
        aria-expanded={open}
        // Desktop windows too narrow for the side gutter fall back to the same ball.
        data-fallback={gutter === 'hidden' ? 'true' : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        大纲
      </button>
      {open ? (
        <>
          <div className="hc-outline-mask" onClick={() => setOpen(false)} />
          <div className="hc-outline-sheet" role="dialog" aria-modal="true" aria-label="文章目录">
            <div className="hc-outline-sheet-head">
              <strong>大纲</strong>
              <button type="button" className="hc-text-button" onClick={() => setOpen(false)}>
                关闭
              </button>
            </div>
            {list}
          </div>
        </>
      ) : null}
    </>
  )
}

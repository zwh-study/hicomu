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

  useEffect(() => {
    if (items.length === 0) return
    const main = document.querySelector<HTMLElement>('.hc-main')
    if (!main) return
    const onScroll = () => {
      let current = ''
      for (const item of items) {
        const node = document.getElementById(item.id)
        if (!node) continue
        if (node.getBoundingClientRect().top - main.getBoundingClientRect().top <= 80) current = item.id
        else break
      }
      setActive(current)
    }
    onScroll()
    main.addEventListener('scroll', onScroll, { passive: true })
    return () => main.removeEventListener('scroll', onScroll)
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
      <aside className="hc-outline-side" aria-label="大纲">
        <div className="hc-outline-title">大纲</div>
        {list}
      </aside>

      <button
        type="button"
        className="hc-outline-fab"
        aria-label="文章目录"
        aria-expanded={open}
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

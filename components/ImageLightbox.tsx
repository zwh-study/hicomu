'use client'

import { useEffect, useState } from 'react'

interface Viewing {
  src: string
  alt: string
}

/**
 * One in-page image viewer for every content image.
 *
 * Images opt in with `data-hc-lightbox`; a single capture-phase listener on the shell
 * opens the overlay instead of letting a chat image's old `<a target=_blank>` escape
 * into another window. Server-rendered images can use the same attribute without
 * becoming client components.
 */
export function ImageLightbox() {
  const [viewing, setViewing] = useState<Viewing | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return
      const trigger = (event.target as Element | null)?.closest<Element>('[data-hc-lightbox]')
      if (!trigger) return
      const image =
        trigger instanceof HTMLImageElement ? trigger : trigger.querySelector('img')
      if (!image) return
      // A chat image used to be wrapped in a link; stop that navigation and show the
      // large image in place. Keyboard activation targets the button, not the image.
      event.preventDefault()
      setViewing({ src: image.currentSrc || image.src, alt: image.alt || '图片' })
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  useEffect(() => {
    if (!viewing) return
    setLoaded(false)
    setZoom(1)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setViewing(null)
      else if (event.key === '+' || event.key === '=') {
        setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))
      } else if (event.key === '-') {
        setZoom((z) => Math.max(0.5, Number((z - 0.5).toFixed(1))))
      } else if (event.key === '0') {
        setZoom(1)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [viewing])

  if (!viewing) return null

  const label = viewing.alt && viewing.alt !== '图片' && viewing.alt !== '聊天图片' ? viewing.alt : '图片预览'

  return (
    <div
      className="hc-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="查看大图"
      onClick={() => setViewing(null)}
    >
      <div className="hc-lightbox-card" onClick={(event) => event.stopPropagation()}>
        <header className="hc-lightbox-head">
          <span className="hc-lightbox-title" title={label}>
            {label}
          </span>
          <div className="hc-lightbox-toolbar">
            <button
              type="button"
              className="hc-lightbox-btn"
              aria-label="缩小"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.5).toFixed(1))))}
            >
              −
            </button>
            <button
              type="button"
              className="hc-lightbox-btn"
              aria-label="重置缩放"
              onClick={() => setZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="hc-lightbox-btn"
              aria-label="放大"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
            >
              +
            </button>
            <a className="hc-lightbox-btn hc-lightbox-btn-primary" href={viewing.src} download="hicomu-image">
              保存
            </a>
            <button
              type="button"
              className="hc-lightbox-close"
              aria-label="关闭"
              onClick={() => setViewing(null)}
            >
              ×
            </button>
          </div>
        </header>
        <div
          className="hc-lightbox-stage"
          onClick={() => setZoom((z) => (z === 1 ? 1.5 : 1))}
          title={zoom === 1 ? '点击放大' : '点击还原'}
        >
          {!loaded ? <span className="hc-lightbox-loading">加载中…</span> : null}
          <img
            className="hc-lightbox-img"
            src={viewing.src}
            alt={viewing.alt}
            style={{ transform: `scale(${zoom})` }}
            onLoad={() => setLoaded(true)}
          />
        </div>
      </div>
    </div>
  )
}

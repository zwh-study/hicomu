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
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setViewing(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [viewing])

  if (!viewing) return null

  return (
    <div className="hc-lightbox" role="dialog" aria-modal="true" aria-label="查看大图" onClick={() => setViewing(null)}>
      <div className="hc-lightbox-toolbar" onClick={(event) => event.stopPropagation()}>
        <a className="hc-lightbox-action" href={viewing.src} download="hicomu-image">
          保存 / 下载
        </a>
        <button
          type="button"
          className="hc-lightbox-action"
          aria-label="关闭"
          onClick={() => setViewing(null)}
        >
          ×
        </button>
      </div>
      <div className="hc-lightbox-stage" onClick={(event) => event.stopPropagation()}>
        {!loaded ? <span className="hc-lightbox-loading">加载中…</span> : null}
        <img
          className="hc-lightbox-img"
          src={viewing.src}
          alt={viewing.alt}
          onLoad={() => setLoaded(true)}
        />
      </div>
    </div>
  )
}

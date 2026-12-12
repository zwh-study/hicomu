'use client'

import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react'

/** A top-layer editor window: neither opening it nor changing its contents reflows the canvas. */
export function PortalStudioDialog({ title, subtitle, className, dialogStyle, placement, children, footer, onCancel, busy }: {
  title: string
  subtitle?: string
  className?: string
  dialogStyle?: CSSProperties
  placement?: 'above' | 'below'
  children: ReactNode
  footer: ReactNode
  onCancel: () => void
  busy?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    const element = dialog.current
    const previous = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  return (
    <dialog ref={dialog} className={`hc-portal-settings-dialog${className ? ` ${className}` : ''}`}
      style={dialogStyle} data-placement={placement} aria-labelledby={heading}
      onClick={(event) => { if (event.target === dialog.current && !busy) onCancel() }}
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel() }}>
      <div className="hc-portal-settings-window">
        <header className="hc-portal-settings-head">
          <div>{subtitle && <span className="hc-hint">{subtitle}</span>}<h2 id={heading}>{title}</h2></div>
          <button type="button" className="hc-text-button" disabled={busy} onClick={onCancel}>关闭</button>
        </header>
        <div className="hc-portal-settings-body" aria-busy={busy}>{children}</div>
        <footer className="hc-portal-settings-foot">{footer}</footer>
      </div>
    </dialog>
  )
}

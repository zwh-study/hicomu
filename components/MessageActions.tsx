'use client'

import { useEffect, useRef, useState } from 'react'

export type MessageAction = { label: string; onSelect: () => void; danger?: boolean }

/**
 * The per-message action menu.
 *
 * This exists because the previous design put 引用/转发 in a row that only became visible
 * on hover — which is no design at all on a phone, and easy to miss even with a mouse.
 * A long-press (or right-click) opens the menu AT THE POINTER, so it is always reachable
 * and never appears somewhere unrelated to what was pressed.
 */
export function useLongPress(onOpen: (point: { x: number; y: number }) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const origin = useRef({ x: 0, y: 0 })

  function clear() {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  return {
    onPointerDown(event: React.PointerEvent) {
      origin.current = { x: event.clientX, y: event.clientY }
      clear()
      timer.current = setTimeout(() => onOpen(origin.current), 450)
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerMove(event: React.PointerEvent) {
      // A drag is a scroll, not a long press.
      const dx = Math.abs(event.clientX - origin.current.x)
      const dy = Math.abs(event.clientY - origin.current.y)
      if (dx > 8 || dy > 8) clear()
    },
    onContextMenu(event: React.MouseEvent) {
      event.preventDefault()
      onOpen({ x: event.clientX, y: event.clientY })
    },
  }
}

export function MessageMenu({
  point,
  actions,
  onClose,
}: {
  point: { x: number; y: number }
  actions: MessageAction[]
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState(point)

  // Keep the menu inside the viewport: a press near the bottom edge must not open a
  // menu that runs off the screen where it cannot be tapped.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const x = Math.min(point.x, window.innerWidth - rect.width - 8)
    const y = point.y + rect.height > window.innerHeight ? point.y - rect.height : point.y
    setPos({ x: Math.max(8, x), y: Math.max(8, y) })
  }, [point])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="hc-menu-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="hc-context-menu"
        style={{ left: pos.x, top: pos.y }}
        role="menu"
        onClick={(event) => event.stopPropagation()}
      >
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            role="menuitem"
            className={action.danger ? 'hc-context-item hc-context-danger' : 'hc-context-item'}
            onClick={() => {
              action.onSelect()
              onClose()
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
    </div>
  )
}

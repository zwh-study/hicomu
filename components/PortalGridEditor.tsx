'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { moduleHasEntry, placementFits, placementsOverlap, PORTAL_COLUMNS, PORTAL_MAX_ROWS } from '@/lib/portal-layout'
import { snapPortalPlacement, type PortalGridHandle, type CanvasGuide } from '@/lib/portal-layout-guides'
import type { PortalDevice, PortalPlacement } from '@/lib/types'
import { PortalGrid, type PortalGridProps } from './PortalGrid'

type Props = Omit<PortalGridProps, 'device' | 'renderControls'> & {
  device: PortalDevice
  onChange: (placements: PortalPlacement[]) => void
  disabled?: boolean
  onOpenSettings: (id: string) => void
  onDuplicate: (id: string) => void
  onRemove: (id: string) => void
  onAddExisting: (id: string) => void
}

type Track = { size: number; gap: number; sizes: number[] }
function track(css: string, gap: number, fallback: number): Track {
  const sizes = css.match(/\d+(?:\.\d+)?px/g)?.map(Number.parseFloat) ?? []
  return { size: fallback, gap, sizes }
}
function trackPixel(t: Track, unit: number): number {
  const i = Math.floor(unit)
  let px = 0
  for (let row = 0; row < i; row++) px += (t.sizes[row] ?? t.size) + t.gap
  return px + (unit - i) * ((t.sizes[i] ?? t.size) + t.gap)
}
function trackUnit(t: Track, px: number): number {
  for (let i = 0; i < t.sizes.length; i++) {
    const step = t.sizes[i] + t.gap
    if (px < step) return i + px / step
    px -= step
  }
  return t.sizes.length + px / (t.size + t.gap)
}

type Gesture = {
  pointer: number
  origin: PortalPlacement
  startX: number
  startY: number
  columns: Track
  rows: Track
  handle: PortalGridHandle
  next: PortalPlacement
}

export function PortalGridEditor({ device, onChange, disabled, onOpenSettings, onDuplicate, onRemove, onAddExisting, ...view }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const cleanupGesture = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanupGesture.current?.(), [])
  const [motion, setMotion] = useState<{ placement: PortalPlacement; guides: CanvasGuide[] } | null>(null)
  const placements = view.layouts[device]
  const displayed = motion ? placements.map((p) => p.moduleId === motion.placement.moduleId ? motion.placement : p) : placements
  const titles = new Map(view.modules.map((m) => [m.id, m.title ?? m.plugin.name]))
  const available = view.modules.filter((m) => !placements.some((p) => p.moduleId === m.id))
  const bottom = placements.reduce((n, p) => Math.max(n, p.y + p.h), 0)
  const peers = (id: string) => placements.filter((p) => p.moduleId !== id)
  const valid = (p: PortalPlacement) => Number.isInteger(p.x) && Number.isInteger(p.y) && Number.isInteger(p.w) && Number.isInteger(p.h) &&
    placementFits(p, device) && !peers(p.moduleId).some((other) => placementsOverlap(p, other))
  function update(next: PortalPlacement) {
    if (valid(next)) onChange(placements.map((p) => p.moduleId === next.moduleId ? next : p))
  }
  function start(event: ReactPointerEvent<HTMLButtonElement>, placement: PortalPlacement, handle: PortalGridHandle) {
    if (disabled || event.button !== 0 || gesture.current) return
    const grid = frame.current?.querySelector('.hc-portal-grid')
    if (!grid) return
    const css = getComputedStyle(grid)
    const rect = grid.getBoundingClientRect()
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    gesture.current = {
      pointer: event.pointerId, origin: placement, next: placement, handle,
      startX: event.clientX, startY: event.clientY,
      columns: track(css.gridTemplateColumns, Number.parseFloat(css.columnGap) || 0, rect.width / PORTAL_COLUMNS[device]),
      rows: track(css.gridTemplateRows, Number.parseFloat(css.rowGap) || 0, 32),
    }
    const up = (nativeEvent: PointerEvent) => end(nativeEvent)
    const cancel = (nativeEvent: PointerEvent) => end(nativeEvent, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', cancel, true)
    window.addEventListener('blur', reset)
    cleanupGesture.current = () => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', cancel, true)
      window.removeEventListener('blur', reset)
    }
  }
  function move(event: PointerEvent) {
    const g = gesture.current
    if (!g || g.pointer !== event.pointerId) return
    const moving = g.handle === 'move'
    const { origin, columns, rows } = g
    const x = trackUnit(columns, trackPixel(columns, moving ? origin.x : origin.x + origin.w) + event.clientX - g.startX)
    const y = trackUnit(rows, trackPixel(rows, moving ? origin.y : origin.y + origin.h) + event.clientY - g.startY)
    const draft = moving ? { ...origin, x, y } : { ...origin, w: x - origin.x, h: y - origin.y }
    const result = snapPortalPlacement({ device, draft, peers: peers(origin.moduleId), handle: g.handle,
      cellPx: { x: (columns.sizes[origin.x] ?? columns.size) + columns.gap, y: (rows.sizes[origin.y] ?? rows.size) + rows.gap } })
    if (valid(result.placement)) {
      g.next = result.placement
      setMotion(result)
    } else {
      setMotion({ placement: g.next, guides: [] })
    }
  }
  function reset() {
    cleanupGesture.current?.()
    cleanupGesture.current = null
    gesture.current = null
    setMotion(null)
  }
  function end(event: PointerEvent, cancel = false) {
    const g = gesture.current
    if (!g || g.pointer !== event.pointerId) return
    reset()
    if (!cancel && g.origin !== g.next) update(g.next)
  }
  function key(event: KeyboardEvent<HTMLButtonElement>, placement: PortalPlacement, resize: boolean) {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!direction) return
    event.preventDefault()
    const [x, y] = direction
    update(resize ? { ...placement, w: placement.w + x, h: placement.h + y } : { ...placement, x: placement.x + x, y: placement.y + y })
  }
  function earlier(id: string) {
    const next = [...placements]
    const index = next.findIndex((p) => p.moduleId === id)
    if (index <= 0) return
    ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
    onChange(next)
  }
  function tools(placement: PortalPlacement) {
    const label = titles.get(placement.moduleId) ?? '模块'
    const module = view.modules.find((m) => m.id === placement.moduleId)
    const handle = (labelText: string, action: 'move' | 'southeast') => (
      <button type="button" disabled={disabled} aria-label={`${labelText}：${label}（可用方向键）`} className="hc-portal-grid-handle"
        onPointerDown={(event) => start(event, placement, action)}
        onKeyDown={(event) => key(event, placement, action !== 'move')}>{labelText}</button>
    )
    return <div className="hc-portal-grid-tools">
      {handle('移动', 'move')}{handle('缩放', 'southeast')}
      <button type="button" disabled={disabled} onClick={() => earlier(placement.moduleId)} aria-label={`阅读顺序提前：${label}`}>顺序↑</button>
      {module && moduleHasEntry(module) && <button type="button" disabled={disabled} onClick={() => update({ ...placement, presentation: placement.presentation ? undefined : 'entry' })}>{placement.presentation ? '常规' : '入口'}</button>}
      <button type="button" disabled={disabled} onClick={() => onOpenSettings(placement.moduleId)} aria-label={`设置：${label}`}>设置</button>
      {module?.mode !== 'music' && <button type="button" disabled={disabled} onClick={() => onDuplicate(placement.moduleId)}>复制</button>}
      <button type="button" disabled={disabled} onClick={() => onChange(peers(placement.moduleId))} aria-label={`在本端隐藏：${label}`}>本端隐藏</button>
      <button type="button" disabled={disabled} onClick={() => onRemove(placement.moduleId)}>移除</button>
    </div>
  }
  const activeGesture = gesture.current
  return <>
    <p className="hc-hint">拖动「移动」或「缩放」手柄；也可聚焦手柄后使用方向键。「顺序↑」只调整阅读顺序。</p>
    {available.length > 0 && <div className="hc-portal-layout-toolbar"><span>未放在本端：</span>{available.map((m) => (
      <span key={m.id} className="hc-portal-unused-module">
        <button type="button" className="hc-text-button" disabled={disabled || bottom >= PORTAL_MAX_ROWS} onClick={() => onAddExisting(m.id)}>放置「{titles.get(m.id)}」</button>
        <button type="button" className="hc-text-button" disabled={disabled} onClick={() => onOpenSettings(m.id)} aria-label={`设置：${titles.get(m.id)}`}>设置</button>
        <button type="button" className="hc-text-button" disabled={disabled} onClick={() => onRemove(m.id)} aria-label={`移除：${titles.get(m.id)}`}>移除</button>
      </span>
    ))}</div>}
    <div ref={frame} className="hc-portal-grid-editor">
      <PortalGrid {...view} layouts={{ ...view.layouts, [device]: displayed }} device={device} renderControls={tools} />
      {activeGesture && motion?.guides.map(({ axis, coordinate }) => {
        const t = axis === 'x' ? activeGesture.columns : activeGesture.rows
        const pixel = Math.max(0, trackPixel(t, coordinate) - t.gap / 2)
        return <div key={axis} aria-hidden="true" className={`hc-portal-guide hc-portal-guide-${axis}`}
          style={axis === 'x' ? { left: pixel } : { top: pixel }} />
      })}
    </div>
  </>
}

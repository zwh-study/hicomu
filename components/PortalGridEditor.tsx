'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { moduleHasEntry, placementFits, placementsOverlap, PORTAL_COLUMNS, PORTAL_MAX_ROWS } from '@/lib/portal-layout'
import { snapPortalPlacement, type PortalGridHandle, type CanvasGuide } from '@/lib/portal-layout-guides'
import type { PortalDevice, PortalPlacement } from '@/lib/types'
import { PortalGrid, type PortalGridProps } from './PortalGrid'

type Props = Omit<PortalGridProps, 'device' | 'renderControls' | 'selectedId' | 'onSelectModule'> & {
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
  gridLeft: number
  gridTop: number
  swap: PortalPlacement | null
}

export function PortalGridEditor({ device, onChange, disabled, onOpenSettings, onDuplicate, onRemove, onAddExisting, ...view }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const cleanupGesture = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanupGesture.current?.(), [])
  const [motion, setMotion] = useState<{ placement: PortalPlacement; guides: CanvasGuide[] } | null>(null)
  const [swapTarget, setSwapTarget] = useState<PortalPlacement | null>(null)
  const placements = view.layouts[device]
  const displayed = motion ? placements.map((p) => p.moduleId === motion.placement.moduleId ? motion.placement : p) : placements
  const titles = new Map(view.modules.map((m) => [m.id, m.title ?? m.plugin.name]))
  const available = view.modules.filter((m) => !placements.some((p) => p.moduleId === m.id))
  const bottom = placements.reduce((n, p) => Math.max(n, p.y + p.h), 0)
  const selected = placements.find((placement) => placement.moduleId === selectedId)
  const selectedModule = selected && view.modules.find((module) => module.id === selected.moduleId)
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
      gridLeft: rect.left, gridTop: rect.top, swap: null,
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
    if (moving) {
      // Dropping onto another module swaps the two; detect the module under the pointer.
      const cx = Math.floor(trackUnit(columns, event.clientX - g.gridLeft))
      const cy = Math.floor(trackUnit(rows, event.clientY - g.gridTop))
      const target = peers(origin.moduleId).find((p) => cx >= p.x && cx < p.x + p.w && cy >= p.y && cy < p.y + p.h) ?? null
      if (target?.moduleId !== g.swap?.moduleId) {
        g.swap = target
        setSwapTarget(target)
      }
    }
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
    setSwapTarget(null)
  }
  function end(event: PointerEvent, cancel = false) {
    const g = gesture.current
    if (!g || g.pointer !== event.pointerId) return
    reset()
    if (cancel) return
    if (g.swap) {
      const a = g.origin
      const b = g.swap
      const cols = PORTAL_COLUMNS[device]
      // Swap positions only; each module keeps its own size. Clamp horizontally so it stays in the grid.
      const clampX = (x: number, w: number) => Math.max(0, Math.min(x, cols - w))
      const nextA = { ...a, x: clampX(b.x, a.w), y: b.y }
      const nextB = { ...b, x: clampX(a.x, b.w), y: a.y }
      const others = placements.filter((p) => p.moduleId !== a.moduleId && p.moduleId !== b.moduleId)
      const ok = (p: PortalPlacement) => placementFits(p, device) && !others.some((o) => placementsOverlap(p, o))
      const keepSize = ok(nextA) && ok(nextB) && !placementsOverlap(nextA, nextB)
      // Fall back to swapping whole rectangles when the sizes can't fit in each other's spot.
      const finalA = keepSize ? nextA : { ...a, x: b.x, y: b.y, w: b.w, h: b.h }
      const finalB = keepSize ? nextB : { ...b, x: a.x, y: a.y, w: a.w, h: a.h }
      onChange(placements.map((p) => p.moduleId === a.moduleId ? finalA : p.moduleId === b.moduleId ? finalB : p))
      return
    }
    if (g.origin !== g.next) update(g.next)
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
    const active = selectedId === placement.moduleId
    const handle = (labelText: string, action: 'move' | 'southeast', icon: string) => (
      <button type="button" disabled={disabled} aria-label={`${labelText}：${label}（可用方向键）`} title={`${labelText}（可用方向键）`}
        className={`hc-portal-grid-handle hc-portal-grid-handle-${action}`}
        onPointerDown={(event) => start(event, placement, action)}
        onKeyDown={(event) => key(event, placement, action !== 'move')}><span aria-hidden="true">{icon}</span></button>
    )
    return <div className="hc-portal-grid-tools">
      <button type="button" className="hc-portal-pick-module" aria-pressed={active}
        aria-label={active ? `取消选择：${label}` : `选择模块：${label}`} title={active ? `完成编辑「${label}」` : `选择「${label}」`}
        onClick={(event) => {
          if (active) {
            setSelectedId(null)
            return
          }
          setSelectedId(placement.moduleId)
          if (event.detail === 0) requestAnimationFrame(() => toolbar.current?.querySelector<HTMLButtonElement>('[data-settings]')?.focus())
        }}><span aria-hidden="true">{active ? '✓' : '⊙'}</span></button>
      {active && <>{handle('移动', 'move', '⠿')}{handle('缩放', 'southeast', '↘')}</>}
    </div>
  }
  const activeGesture = gesture.current
  return <>
    <div className="hc-portal-command-shelf" ref={toolbar} role="group" aria-label="选中模块操作">
      {selected && selectedModule ? <>
        <strong className="hc-portal-action-title" title={titles.get(selected.moduleId)}>{titles.get(selected.moduleId)}</strong>
        <button type="button" className="hc-portal-action hc-portal-action-primary" data-settings disabled={disabled} onClick={() => onOpenSettings(selected.moduleId)}>设置</button>
        {selectedModule.mode !== 'music' && <button type="button" className="hc-portal-action" disabled={disabled} onClick={() => onDuplicate(selected.moduleId)}>复制</button>}
        <button type="button" className="hc-portal-action" disabled={disabled} onClick={() => earlier(selected.moduleId)} aria-label="阅读顺序提前">顺序↑</button>
        {moduleHasEntry(selectedModule) && <button type="button" className="hc-portal-action" disabled={disabled} onClick={() => update({ ...selected, presentation: selected.presentation ? undefined : 'entry' })}>{selected.presentation ? '常规' : '入口'}</button>}
        <button type="button" className="hc-portal-action" disabled={disabled} onClick={() => { onChange(peers(selected.moduleId)); setSelectedId(null) }}>本端隐藏</button>
        <button type="button" className="hc-portal-action hc-portal-action-danger" disabled={disabled} onClick={() => onRemove(selected.moduleId)}>移除</button>
      </> : <span className="hc-hint">选中模块可设置、复制或调整排布</span>}
    </div>
    <p className="hc-hint hc-portal-editor-hint">用手柄移动或缩放，也可用方向键；把模块拖到另一个模块上松开即可交换位置。「顺序↑」只调整阅读顺序。</p>
    {available.length > 0 && <div className="hc-portal-layout-toolbar"><span>未放在本端：</span>{available.map((m) => (
      <span key={m.id} className="hc-portal-unused-module">
        <button type="button" className="hc-text-button" disabled={disabled || bottom >= PORTAL_MAX_ROWS} onClick={() => onAddExisting(m.id)}>放置「{titles.get(m.id)}」</button>
        <button type="button" className="hc-text-button" disabled={disabled} onClick={() => onOpenSettings(m.id)} aria-label={`设置：${titles.get(m.id)}`}>设置</button>
        <button type="button" className="hc-text-button" disabled={disabled} onClick={() => onRemove(m.id)} aria-label={`移除：${titles.get(m.id)}`}>移除</button>
      </span>
    ))}</div>}
    <div ref={frame} className="hc-portal-grid-editor" data-dragging={Boolean(motion)}>
      <PortalGrid {...view} layouts={{ ...view.layouts, [device]: displayed }} device={device} renderControls={tools}
        selectedId={selectedId} onSelectModule={setSelectedId} />
      {!placements.length && <p className="hc-portal-grid-empty">这一端还没有放置模块。</p>}
      {activeGesture && swapTarget && (() => {
        const { columns: c, rows: rw } = activeGesture
        const left = trackPixel(c, swapTarget.x)
        const top = trackPixel(rw, swapTarget.y)
        return <div aria-hidden="true" className="hc-portal-swap-target"
          style={{ left, top, width: trackPixel(c, swapTarget.x + swapTarget.w) - left - c.gap,
            height: trackPixel(rw, swapTarget.y + swapTarget.h) - top - rw.gap }}><span>松开以交换位置</span></div>
      })()}
      {activeGesture && !swapTarget && motion?.guides.map(({ axis, coordinate }) => {
        const t = axis === 'x' ? activeGesture.columns : activeGesture.rows
        const pixel = Math.max(0, trackPixel(t, coordinate) - t.gap / 2)
        return <div key={axis} aria-hidden="true" className={`hc-portal-guide hc-portal-guide-${axis}`}
          style={axis === 'x' ? { left: pixel } : { top: pixel }} />
      })}
    </div>
  </>
}

'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { moduleHasEntry, placementFits, placementsOverlap, PORTAL_COLUMNS } from '@/lib/portal-layout'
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

type PeerBox = { placement: PortalPlacement; left: number; top: number; width: number; height: number }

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
  peerBoxes: PeerBox[]
  swap: PeerBox | null
}

export function PortalGridEditor({ device, onChange, disabled, onOpenSettings, onDuplicate, onRemove, ...view }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const cleanupGesture = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanupGesture.current?.(), [])
  useEffect(() => {
    if (!selectedId) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (document.querySelector('dialog[open]')) return
      setSelectedId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedId])
  const [motion, setMotion] = useState<{ placement: PortalPlacement; guides: CanvasGuide[] } | null>(null)
  const [swapTarget, setSwapTarget] = useState<PeerBox | null>(null)
  const placements = view.layouts[device]
  const displayed = motion ? placements.map((p) => p.moduleId === motion.placement.moduleId ? motion.placement : p) : placements
  const titles = new Map(view.modules.map((m) => [m.id, m.title ?? m.plugin.name]))
  const peers = (id: string) => placements.filter((p) => p.moduleId !== id)
  const valid = (p: PortalPlacement) => Number.isInteger(p.x) && Number.isInteger(p.y) && Number.isInteger(p.w) && Number.isInteger(p.h) &&
    placementFits(p, device) && !peers(p.moduleId).some((other) => placementsOverlap(p, other))
  function update(next: PortalPlacement) {
    if (valid(next)) onChange(placements.map((p) => p.moduleId === next.moduleId ? next : p))
  }
  function start(event: ReactPointerEvent<HTMLButtonElement>, placement: PortalPlacement, handle: PortalGridHandle) {
    if (disabled || event.button !== 0 || gesture.current) return
    const grid = frame.current?.querySelector('.hc-portal-grid')
    if (!grid || !frame.current) return
    const css = getComputedStyle(grid)
    const rect = grid.getBoundingClientRect()
    const frameRect = frame.current.getBoundingClientRect()
    const peerById = new Map(peers(placement.moduleId).map((p) => [p.moduleId, p]))
    const peerBoxes: PeerBox[] = []
    for (const el of grid.querySelectorAll<HTMLElement>('.hc-portal-grid-cell[data-module-id]')) {
      const peer = el.dataset.moduleId ? peerById.get(el.dataset.moduleId) : undefined
      if (!peer) continue
      const r = el.getBoundingClientRect()
      peerBoxes.push({
        placement: peer,
        left: r.left - frameRect.left,
        top: r.top - frameRect.top,
        width: r.width,
        height: r.height,
      })
    }
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    gesture.current = {
      pointer: event.pointerId, origin: placement, next: placement, handle,
      startX: event.clientX, startY: event.clientY,
      gridLeft: rect.left, gridTop: rect.top, peerBoxes, swap: null,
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
    if (moving && frame.current) {
      // Dropping onto another module swaps the two; detect the visual module under the pointer.
      const frameRect = frame.current.getBoundingClientRect()
      const px = event.clientX - frameRect.left
      const py = event.clientY - frameRect.top
      const target = g.peerBoxes.find((b) => px >= b.left && px <= b.left + b.width && py >= b.top && py <= b.top + b.height) ?? null
      if (target?.placement.moduleId !== g.swap?.placement.moduleId) {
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
      const b = g.swap.placement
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
    const mod = view.modules.find((module) => module.id === placement.moduleId)
    const handle = (labelText: string, action: 'move' | 'southeast', icon: string) => (
      <button type="button" disabled={disabled} aria-label={`${labelText}：${label}（可用方向键）`} title={`${labelText}（可用方向键）`}
        className={`hc-portal-grid-handle hc-portal-grid-handle-${action}`}
        onPointerDown={(event) => start(event, placement, action)}
        onKeyDown={(event) => key(event, placement, action !== 'move')}><span aria-hidden="true">{icon}</span></button>
    )
    const pickButton = (
      <button type="button" className="hc-portal-pick-module" aria-pressed={active}
        aria-label={active ? `取消选择：${label}` : `选择模块：${label}`} title={active ? `完成编辑「${label}」` : `选择「${label}」`}
        onClick={(event) => {
          if (active) {
            setSelectedId(null)
            return
          }
          setSelectedId(placement.moduleId)
          if (event.detail === 0) {
            requestAnimationFrame(() => frame.current?.querySelector<HTMLButtonElement>('[data-selected="true"] [data-settings]')?.focus())
          }
        }}><span aria-hidden="true">{active ? '✓' : '⊙'}</span></button>
    )
    return <div className="hc-portal-grid-tools">
      {active && mod ? <>
        <div className="hc-portal-block-bar" role="toolbar" aria-label={`${label} 操作`}>
          <button type="button" className="hc-portal-action hc-portal-action-primary" data-settings disabled={disabled} onClick={() => onOpenSettings(placement.moduleId)}>设置</button>
          {mod.mode !== 'music' && <button type="button" className="hc-portal-action" disabled={disabled} onClick={() => onDuplicate(placement.moduleId)}>复制</button>}
          <button type="button" className="hc-portal-action" disabled={disabled} onClick={() => earlier(placement.moduleId)} aria-label="阅读顺序提前" title="阅读顺序提前">顺序↑</button>
          {moduleHasEntry(mod) && <button type="button" className="hc-portal-action" disabled={disabled} onClick={() => update({ ...placement, presentation: placement.presentation ? undefined : 'entry' })}>{placement.presentation ? '常规' : '入口'}</button>}
          <button type="button" className="hc-portal-action" disabled={disabled} onClick={() => { onChange(peers(placement.moduleId)); setSelectedId(null) }}>本端隐藏</button>
          <button type="button" className="hc-portal-action hc-portal-action-danger" disabled={disabled} onClick={() => onRemove(placement.moduleId)}>移除</button>
          <span className="hc-portal-block-sep" aria-hidden="true" />
          {handle('移动', 'move', '⠿')}
          {pickButton}
        </div>
        {handle('缩放', 'southeast', '↘')}
      </> : pickButton}
    </div>
  }
  const activeGesture = gesture.current
  return <>
    <p className="hc-hint hc-portal-editor-hint">点击模块即可在块内设置、复制、移动或缩放；拖到另一模块上松开可交换位置（按 Esc 取消选中）。</p>
    <div
      ref={frame}
      className="hc-portal-grid-editor"
      data-dragging={Boolean(motion)}
      onClick={(event) => {
        if (event.target === frame.current && selectedId) setSelectedId(null)
      }}
    >
      <PortalGrid {...view} layouts={{ ...view.layouts, [device]: displayed }} device={device} renderControls={tools}
        selectedId={selectedId} onSelectModule={setSelectedId} />
      {!placements.length && <p className="hc-portal-grid-empty">这一端还没有放置模块。可从插件面板拖入或点击添加，也可使用「快速开始」一键编排。</p>}
      {activeGesture && motion && !swapTarget && (
        <div className="hc-portal-motion-badge" aria-hidden="true">
          列 {motion.placement.x + 1}–{motion.placement.x + motion.placement.w} / {PORTAL_COLUMNS[device]} · 行 {motion.placement.y + 1}（宽 {motion.placement.w} × 高 {motion.placement.h}）
        </div>
      )}
      {activeGesture && swapTarget && (
        <div aria-hidden="true" className="hc-portal-swap-target"
          style={{ left: swapTarget.left, top: swapTarget.top, width: swapTarget.width, height: swapTarget.height }}><span>松开以交换位置</span></div>
      )}
      {activeGesture && !swapTarget && motion?.guides.map(({ axis, coordinate }) => {
        const t = axis === 'x' ? activeGesture.columns : activeGesture.rows
        const pixel = Math.max(0, trackPixel(t, coordinate) - t.gap / 2)
        return <div key={axis} aria-hidden="true" className={`hc-portal-guide hc-portal-guide-${axis}`}
          style={axis === 'x' ? { left: pixel } : { top: pixel }} />
      })}
    </div>
  </>
}

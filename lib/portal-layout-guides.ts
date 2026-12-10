import { placementFits, placementsOverlap, PORTAL_COLUMNS, PORTAL_MAX_ROWS } from './portal-layout'
import type { PortalDevice, PortalPlacement } from './types'

export type CanvasGuide = { axis: 'x' | 'y'; coordinate: number }
export type PortalGridHandle = 'move' | 'east' | 'south' | 'southeast'
type Candidate = { value: number; guide?: number }

function candidates(raw: number, anchors: number[], offsets: number[], lower: number, upper: number, px: number): Candidate[] {
  const byValue = new Map<number, Candidate>()
  const guides = anchors.flatMap((guide) => offsets.map((offset) => ({ guide, value: guide - offset })))
    .filter(({ value }) => Number.isInteger(value) && value >= lower && value <= upper && Math.abs(value - raw) * px <= 8)
    .sort((a, b) => Math.abs(a.value - raw) - Math.abs(b.value - raw))
  for (const guide of guides) if (!byValue.has(guide.value)) byValue.set(guide.value, guide)
  const nearest = Math.max(lower, Math.min(upper, Math.round(raw)))
  for (const value of [nearest, nearest - 1, nearest + 1, nearest - 2, nearest + 2]) {
    if (value >= lower && value <= upper && !byValue.has(value)) byValue.set(value, { value })
  }
  return [...byValue.values()]
}

export function snapPortalPlacement(input: {
  device: PortalDevice
  draft: PortalPlacement
  peers: readonly PortalPlacement[]
  handle: PortalGridHandle
  cellPx: { x: number; y: number }
}): { placement: PortalPlacement; guides: CanvasGuide[] } {
  const { device, draft, handle, cellPx } = input
  const peers = input.peers.filter((p) => p.moduleId !== draft.moduleId)
  const cols = PORTAL_COLUMNS[device]
  const isMove = handle === 'move'
  const xActive = isMove || handle === 'east' || handle === 'southeast'
  const yActive = isMove || handle === 'south' || handle === 'southeast'
  const right = draft.x + draft.w
  const bottom = draft.y + draft.h
  const x = xActive ? candidates(isMove ? draft.x : right,
    [...peers.flatMap((p) => [p.x, p.x + p.w / 2, p.x + p.w]), cols / 4, cols / 2, cols * 3 / 4],
    isMove ? [0, draft.w, draft.w / 2] : [0],
    isMove ? 0 : draft.x + 1, isMove ? cols - draft.w : cols, cellPx.x) : [{ value: right }]
  const y = yActive ? candidates(isMove ? draft.y : bottom,
    peers.flatMap((p) => [p.y, p.y + p.h / 2, p.y + p.h]),
    isMove ? [0, draft.h, draft.h / 2] : [0],
    isMove ? 0 : draft.y + 1, isMove ? PORTAL_MAX_ROWS - draft.h : PORTAL_MAX_ROWS, cellPx.y) : [{ value: bottom }]
  const options = x.flatMap((cx) => y.map((cy) => {
    const placement = isMove ? { ...draft, x: cx.value, y: cy.value } : {
      ...draft, w: cx.value - draft.x, h: cy.value - draft.y,
    }
    const guides: CanvasGuide[] = []
    if (cx.guide !== undefined) guides.push({ axis: 'x', coordinate: cx.guide })
    if (cy.guide !== undefined) guides.push({ axis: 'y', coordinate: cy.guide })
    const distance = Math.hypot((cx.value - (isMove ? draft.x : right)) * cellPx.x, (cy.value - (isMove ? draft.y : bottom)) * cellPx.y)
    return { placement, guides, distance }
  })).filter(({ placement }) => placementFits(placement, device) && !peers.some((p) => placementsOverlap(p, placement)))
  options.sort((a, b) => a.distance - b.distance || b.guides.length - a.guides.length)
  const picked = options[0]
  return picked ? { placement: picked.placement, guides: picked.guides } : { placement: draft, guides: [] }
}

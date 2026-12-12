import { expect, it } from 'vitest'
import { snapPortalPlacement } from '../lib/portal-layout-guides'
import type { PortalPlacement } from '../lib/types'

const base: PortalPlacement = { moduleId: 'a', x: 0, y: 0, w: 2, h: 2 }
function snap(draft: Partial<PortalPlacement>, peers: PortalPlacement[] = [], handle: 'move' | 'east' | 'south' | 'southeast' = 'move') {
  return snapPortalPlacement({ device: 'desktop', draft: { ...base, ...draft }, peers, handle, cellPx: { x: 50, y: 50 } })
}

it('snaps_to_quarter_center_and_peer_edges', () => {
  for (const x of [3, 6, 9]) {
    expect(snap({ x: x - 0.1, w: 1 })).toMatchObject({ placement: { x }, guides: [{ axis: 'x', coordinate: x }] })
  }
  const peer = { ...base, moduleId: 'b', x: 4, y: 8 }
  expect(snap({ x: 3.9 }, [peer])).toMatchObject({ placement: { x: 4 }, guides: [{ axis: 'x', coordinate: 4 }] })
  expect(snap({ x: 3.9, w: 2, y: 2 }, [{ ...peer, x: 3, w: 4 }]).guides).toContainEqual({ axis: 'x', coordinate: 5 })
})

it('resize_snaps_only_active_edges', () => {
  expect(snap({ x: 2, y: 1, w: 3.9 }, [], 'east')).toMatchObject({ placement: { x: 2, y: 1, w: 4, h: 2 } })
})

it('rejects_snap_into_collision', () => {
  const peer = { ...base, moduleId: 'b', x: 3, y: 0 }
  const result = snap({ x: 2.92 }, [peer])
  expect(result.placement.x).not.toBe(3)
  expect(result.guides).not.toContainEqual({ axis: 'x', coordinate: 3 })
})

it('releases_outside_threshold', () => {
  expect(snap({ x: 2.81, w: 1 }).guides).toEqual([])
})

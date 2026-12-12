import { PORTAL_COLUMNS, PORTAL_MAX_ROWS } from './portal-layout'
import type { PortalConfig, PortalDevice, PortalLayouts } from './types'

export type StudioModuleAction = { type: 'hide'; id: string; device: PortalDevice } | { type: 'remove'; id: string }

export function applyStudioModuleAction(portal: PortalConfig, action: StudioModuleAction): PortalConfig {
  const { layouts } = portal
  const without = (device: PortalDevice) => layouts?.[device].filter((item) => item.moduleId !== action.id) ?? []
  if (action.type === 'hide') return layouts ? { ...portal, layouts: { ...layouts, [action.device]: without(action.device) } } : portal
  return {
    ...portal,
    modules: portal.modules.filter((item) => item.id !== action.id),
    ...(layouts ? { layouts: { desktop: without('desktop'), mobile: without('mobile') } } : {}),
  }
}

export function appendStudioPlacement(layouts: PortalLayouts, device: PortalDevice, id: string): PortalLayouts {
  const side = layouts[device]
  if (side.some((item) => item.moduleId === id)) return layouts
  const y = side.reduce((bottom, item) => Math.max(bottom, item.y + item.h), 0)
  if (y >= PORTAL_MAX_ROWS) return layouts
  const w = Math.min(4, PORTAL_COLUMNS[device])
  return { ...layouts, [device]: [...side, { moduleId: id, x: 0, y, w, h: 1 }] }
}

export function buildStudioFallback(ids: readonly string[]): PortalLayouts {
  const list = [...new Set(ids)].slice(0, PORTAL_MAX_ROWS)
  const stack = (device: PortalDevice) => list.map((moduleId, y) => ({ moduleId, x: 0, y, w: PORTAL_COLUMNS[device], h: 1 }))
  return { desktop: stack('desktop'), mobile: stack('mobile') }
}

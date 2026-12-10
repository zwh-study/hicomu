import type { ResolvedPortalModule } from './portal-config'
import type { PortalConfig, PortalDevice, PortalLayouts, PortalLegacySnapshot, PortalModule, PortalPlacement, PortalPublication } from './types'

export const PORTAL_COLUMNS: Record<PortalDevice, number> = { desktop: 12, mobile: 4 }
export const PORTAL_MAX_ROWS = 200
export const PORTAL_DEVICES = ['desktop', 'mobile'] as const

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

export function placementsOverlap(a: PortalPlacement, b: PortalPlacement): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

export function placementFits(p: PortalPlacement, device: PortalDevice): boolean {
  return p.x >= 0 && p.y >= 0 && p.w >= 1 && p.h >= 1 &&
    p.x + p.w <= PORTAL_COLUMNS[device] && p.y + p.h <= PORTAL_MAX_ROWS
}

/** On reads only, skip references to modules no longer in the manifest. */
export function parsePortalLayouts(raw: unknown, modules: readonly PortalModule[], skipMissing = false): PortalLayouts {
  if (!record(raw)) throw new Error('invalid_portal')
  const ids = new Set(modules.map((module) => module.id))
  const layouts: PortalLayouts = { desktop: [], mobile: [] }
  for (const device of PORTAL_DEVICES) {
    const input = raw[device]
    if (!Array.isArray(input) || input.length > PORTAL_MAX_ROWS) throw new Error('invalid_portal')
    const seen = new Set<string>()
    for (const item of input) {
      if (!record(item)) throw new Error('invalid_portal')
      const { moduleId, x, y, w, h, presentation } = item
      if (typeof moduleId !== 'string') throw new Error('invalid_portal')
      if (skipMissing && !ids.has(moduleId)) continue
      if (!ids.has(moduleId) || seen.has(moduleId) || !integer(x) || !integer(y) ||
          !integer(w) || !integer(h) || (presentation !== undefined && presentation !== 'entry')) {
        throw new Error('invalid_portal')
      }
      const placement: PortalPlacement = { moduleId, x, y, w, h, ...(presentation ? { presentation } : {}) }
      if (!placementFits(placement, device) || layouts[device].some((other) => placementsOverlap(placement, other))) {
        throw new Error('invalid_portal')
      }
      seen.add(moduleId)
      layouts[device].push(placement)
    }
  }
  return layouts
}

export function portalLegacySnapshot(portal: PortalConfig): PortalLegacySnapshot {
  return portal.legacySnapshot ?? {
    source: portal.layouts ? 'compatibility' : 'pre_grid',
    moduleIds: portal.modules.map((module) => module.id),
  }
}

export function portalPublication(portal: PortalConfig): PortalPublication {
  return portal.layouts && portal.publishedLayout !== 'legacy' ? 'grid' : 'legacy'
}

export function publishedPortalView(portal: PortalConfig, visible: readonly ResolvedPortalModule[]): { layout: PortalPublication; modules: ResolvedPortalModule[] } {
  const layout = portalPublication(portal)
  if (layout === 'grid' || !portal.legacySnapshot) return { layout, modules: [...visible] }
  const byId = new Map(visible.map((module) => [module.id, module]))
  return { layout, modules: portal.legacySnapshot.moduleIds.flatMap((id) => {
    const module = byId.get(id)
    return module ? [module] : []
  }) }
}

export function moduleHasEntry(module: ResolvedPortalModule): boolean {
  return module.plugin.surfaces.some((surface) => surface.type === 'nav')
}

export function resolvePortalPlacements(layout: readonly PortalPlacement[], visibleModules: readonly ResolvedPortalModule[]): Array<{ placement: PortalPlacement; module: ResolvedPortalModule }> {
  const modules = new Map(visibleModules.map((module) => [module.id, module]))
  return layout.flatMap((position) => {
    const module = modules.get(position.moduleId)
    if (!module) return []
    const { presentation, ...geometry } = position
    const placement = presentation && moduleHasEntry(module) ? position : geometry
    return [{ module, placement }]
  })
}

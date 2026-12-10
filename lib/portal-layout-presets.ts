import type { PortalLayouts, PortalModule, PortalPlacement } from './types'

export type HomeLayoutPreset = 'focus' | 'index'

export function buildPortalLayouts(input: {
  preset: HomeLayoutPreset
  modules: readonly PortalModule[]
  focalModuleId?: string
  entryModuleIds: readonly string[]
}): PortalLayouts {
  const ids = new Set(input.modules.map((module) => module.id))
  const focus = input.focalModuleId && ids.has(input.focalModuleId) ? input.focalModuleId : undefined
  const entries = [...new Set(input.entryModuleIds)].filter((id) => ids.has(id) && id !== focus).slice(0, 48)
  const featured = input.preset === 'focus' && Boolean(focus)
  const desktop: PortalPlacement[] = focus ? [{
    moduleId: focus, x: 0, y: 0, w: featured && entries.length ? 8 : 12,
    h: featured ? Math.max(2, entries.length) : 1,
  }] : []
  const mobile: PortalPlacement[] = focus ? [{ moduleId: focus, x: 0, y: 0, w: 4, h: featured ? 2 : 1 }] : []
  for (const [i, moduleId] of entries.entries()) {
    desktop.push({ moduleId, x: featured ? 8 : (i % 3) * 4,
      y: featured ? i : (focus ? 1 : 0) + Math.floor(i / 3), w: 4, h: 1, presentation: 'entry' })
    mobile.push({ moduleId, x: 0, y: i + (mobile[0]?.moduleId === focus && focus ? mobile[0].h : 0), w: 4, h: 1, presentation: 'entry' })
  }
  return { desktop, mobile }
}

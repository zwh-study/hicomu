import type { PortalLayouts, PortalModule, PortalPlacement } from './types'

export type HomeLayoutPreset = 'focus' | 'index' | 'bento'

export function buildPortalLayouts(input: {
  preset: HomeLayoutPreset
  modules: readonly PortalModule[]
  focalModuleId?: string
  entryModuleIds: readonly string[]
  extraModuleIds?: readonly string[]
}): PortalLayouts {
  const ids = new Set(input.modules.map((module) => module.id))
  const focus = input.focalModuleId && ids.has(input.focalModuleId) ? input.focalModuleId : undefined
  const entries = [...new Set(input.entryModuleIds)].filter((id) => ids.has(id) && id !== focus).slice(0, 48)

  if (input.preset === 'bento') {
    const entrySet = new Set(entries)
    const extras = [...new Set(input.extraModuleIds ?? [])].filter(
      (id) => ids.has(id) && id !== focus && !entrySet.has(id),
    )
    const desktop: PortalPlacement[] = []
    const mobile: PortalPlacement[] = []

    const topEntries = focus ? entries.slice(0, 4) : []
    const tailEntries = focus ? entries.slice(4) : entries

    if (focus) {
      desktop.push({
        moduleId: focus,
        x: 0,
        y: 0,
        w: topEntries.length > 0 ? 6 : 12,
        h: 2,
      })
      mobile.push({ moduleId: focus, x: 0, y: 0, w: 4, h: 2 })
    }

    // Place up to 4 quick entry tiles beside the focal card as a crisp 2x2 Bento cluster.
    if (topEntries.length === 1) {
      desktop.push({ moduleId: topEntries[0], x: 6, y: 0, w: 6, h: 2, presentation: 'entry' })
    } else if (topEntries.length === 2) {
      desktop.push({ moduleId: topEntries[0], x: 6, y: 0, w: 6, h: 1, presentation: 'entry' })
      desktop.push({ moduleId: topEntries[1], x: 6, y: 1, w: 6, h: 1, presentation: 'entry' })
    } else if (topEntries.length === 3) {
      desktop.push({ moduleId: topEntries[0], x: 6, y: 0, w: 3, h: 1, presentation: 'entry' })
      desktop.push({ moduleId: topEntries[1], x: 9, y: 0, w: 3, h: 1, presentation: 'entry' })
      desktop.push({ moduleId: topEntries[2], x: 6, y: 1, w: 6, h: 1, presentation: 'entry' })
    } else if (topEntries.length === 4) {
      desktop.push({ moduleId: topEntries[0], x: 6, y: 0, w: 3, h: 1, presentation: 'entry' })
      desktop.push({ moduleId: topEntries[1], x: 9, y: 0, w: 3, h: 1, presentation: 'entry' })
      desktop.push({ moduleId: topEntries[2], x: 6, y: 1, w: 3, h: 1, presentation: 'entry' })
      desktop.push({ moduleId: topEntries[3], x: 9, y: 1, w: 3, h: 1, presentation: 'entry' })
    }

    let mobileY = focus ? 2 : 0
    for (let i = 0; i < topEntries.length; i += 2) {
      const pair = topEntries.slice(i, i + 2)
      if (pair.length === 2) {
        mobile.push({ moduleId: pair[0], x: 0, y: mobileY, w: 2, h: 1, presentation: 'entry' })
        mobile.push({ moduleId: pair[1], x: 2, y: mobileY, w: 2, h: 1, presentation: 'entry' })
      } else {
        mobile.push({ moduleId: pair[0], x: 0, y: mobileY, w: 4, h: 1, presentation: 'entry' })
      }
      mobileY += 1
    }

    // Remaining entries and content cards sit below in flush 2-column Bento rows.
    const bottomItems: Array<{ moduleId: string; presentation?: 'entry' }> = [
      ...tailEntries.map((moduleId) => ({ moduleId, presentation: 'entry' as const })),
      ...extras.map((moduleId) => ({ moduleId })),
    ]
    let desktopY = focus ? 2 : 0
    for (let i = 0; i < bottomItems.length; i += 2) {
      const pair = bottomItems.slice(i, i + 2)
      if (pair.length === 2) {
        desktop.push({ moduleId: pair[0].moduleId, x: 0, y: desktopY, w: 6, h: 1, ...(pair[0].presentation ? { presentation: pair[0].presentation } : {}) })
        desktop.push({ moduleId: pair[1].moduleId, x: 6, y: desktopY, w: 6, h: 1, ...(pair[1].presentation ? { presentation: pair[1].presentation } : {}) })
      } else {
        desktop.push({ moduleId: pair[0].moduleId, x: 0, y: desktopY, w: 12, h: 1, ...(pair[0].presentation ? { presentation: pair[0].presentation } : {}) })
      }
      desktopY += 1
    }
    for (const item of bottomItems) {
      mobile.push({ moduleId: item.moduleId, x: 0, y: mobileY, w: 4, h: 1, ...(item.presentation ? { presentation: item.presentation } : {}) })
      mobileY += 1
    }

    return { desktop, mobile }
  }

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

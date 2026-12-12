import { expect, it } from 'vitest'
import { applyStudioModuleAction, appendStudioPlacement, buildStudioFallback } from '../lib/portal-studio-modules'
import type { PortalConfig } from '../lib/types'

const initial: PortalConfig = {
  modules: [
    { id: 'intro', pluginId: 'text-block', mode: 'text', config: {}, limit: 1 },
    { id: 'blog', pluginId: 'blog', mode: 'entry', config: {}, limit: 1 },
  ],
  legacySnapshot: { source: 'pre_grid', moduleIds: ['intro', 'blog'] },
  publishedLayout: 'legacy',
  layouts: {
    desktop: [{ moduleId: 'intro', x: 0, y: 0, w: 6, h: 1 }],
    mobile: [{ moduleId: 'intro', x: 0, y: 0, w: 4, h: 1 }],
  },
}

it('hide_removes_only_one_placement', () => {
  const updated = applyStudioModuleAction(initial, { type: 'hide', id: 'intro', device: 'mobile' })
  expect(updated.modules).toEqual(initial.modules)
  expect(updated.layouts).toEqual({ desktop: initial.layouts!.desktop, mobile: [] })
  expect(initial.layouts!.mobile).toHaveLength(1)
})

it('remove_prunes_both_placements but preserves the immutable snapshot', () => {
  const updated = applyStudioModuleAction(initial, { type: 'remove', id: 'intro' })
  expect(updated.modules.map((item) => item.id)).toEqual(['blog'])
  expect(updated.layouts).toEqual({ desktop: [], mobile: [] })
  expect(updated.legacySnapshot).toEqual({ source: 'pre_grid', moduleIds: ['intro', 'blog'] })
  expect(updated.publishedLayout).toBe('legacy')
})

it('adds only to the selected device and skips duplicate placement', () => {
  const next = appendStudioPlacement(initial.layouts!, 'mobile', 'blog')
  expect(next.desktop).toEqual(initial.layouts?.desktop)
  expect(next.mobile[1]).toEqual({ moduleId: 'blog', x: 0, y: 1, w: 4, h: 1 })
  expect(appendStudioPlacement(next, 'mobile', 'blog')).toBe(next)
})

it('builds an editable single column without assigning arbitrary content roles', () => {
  const fallback = buildStudioFallback(['intro', 'blog'])
  expect(fallback.desktop).toEqual([
    { moduleId: 'intro', x: 0, y: 0, w: 12, h: 1 }, { moduleId: 'blog', x: 0, y: 1, w: 12, h: 1 },
  ])
  expect(fallback.mobile.map((item) => [item.moduleId, item.y, item.w])).toEqual([['intro', 0, 4], ['blog', 1, 4]])
})

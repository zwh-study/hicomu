import { expect, it } from 'vitest'
import { buildPortalLayouts } from '../lib/portal-layout-presets'
import type { PortalModule } from '../lib/types'

const modules: PortalModule[] = [
  { id: 'cred', pluginId: 'text-block', mode: 'text', config: {}, limit: 1 },
  { id: 'posts', pluginId: 'blog', mode: 'stream', config: {}, limit: 1 },
  { id: 'hidden', pluginId: 'image-block', mode: 'image', config: {}, limit: 1 },
]

it('focus_requires_explicit_selection', () => {
  const proposal = buildPortalLayouts({ preset: 'focus', modules, entryModuleIds: ['posts'] })
  expect(proposal.desktop.map((p) => [p.moduleId, p.presentation])).toEqual([['posts', 'entry']])
  expect(proposal.mobile.map((p) => p.moduleId)).toEqual(['posts'])
})

it('index_and_focus_make_distinct_dual_layouts', () => {
  const selection = { modules, focalModuleId: 'cred', entryModuleIds: ['posts', 'cred', 'missing', 'posts'] }
  const index = buildPortalLayouts({ ...selection, preset: 'index' })
  const focus = buildPortalLayouts({ ...selection, preset: 'focus' })
  expect(index.desktop.map((p) => [p.moduleId, p.y, p.w])).toEqual([['cred', 0, 12], ['posts', 1, 4]])
  expect(focus.desktop.map((p) => [p.moduleId, p.y, p.w])).toEqual([['cred', 0, 8], ['posts', 0, 4]])
  expect(index.mobile.map((p) => p.moduleId)).toEqual(['cred', 'posts'])
  expect(focus.mobile.map((p) => [p.moduleId, p.h])).toEqual([['cred', 2], ['posts', 1]])
})

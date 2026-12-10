import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { PATCH as patchCommunity } from '../app/api/communities/[id]/portal/route'
import { PATCH as patchHome } from '../app/api/homes/[id]/portal/route'
import { signSession } from '../lib/auth'
import { addMember, createCommunity, createHome } from '../lib/communities'
import { loadCommunityManifest, saveCommunityManifest } from '../lib/plugins/host'
import { legacyPortalModules, normalizePortalConfig, savePortalConfig } from '../lib/portal'
import { createUser } from '../lib/users'

let dir: string
const header = { id: 'header', pluginId: 'space-header', mode: 'header', limit: 1, config: {} } as const
const intro = { id: 'intro', pluginId: 'text-block', mode: 'text', limit: 1, config: {} } as const
const place = { moduleId: 'header', x: 0, y: 0, w: 4, h: 1 }
const empty = { desktop: [], mobile: [] }

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-grid-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#3b82f6' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

async function community() {
  return createCommunity({ owner: 'alice', name: 'Layout', slug: 'layout-test' })
}

function patch(kind: 'homes' | 'communities', id: string, body: unknown, actor = 'alice') {
  const route = kind === 'homes' ? patchHome : patchCommunity
  return route(new Request(`http://localhost/api/${kind}/${id}/portal`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: `hicomu_session=${encodeURIComponent(signSession(actor))}` },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id }) })
}

it('legacy_has_no_layouts and opts in without changing installed plugins', async () => {
  const space = await community()
  const before = await loadCommunityManifest(space.id)
  delete before.portal // Simulate a pre-instance manifest, not a newly created community.
  await saveCommunityManifest(space.id, before)
  const expected = { modules: legacyPortalModules(before, 'community') }
  expect((await loadCommunityManifest(space.id)).portal?.layouts).toBeUndefined()
  const layouts = { desktop: [{ ...place, moduleId: expected.modules[0].id }], mobile: [] }
  const res = await patch('communities', space.id, { layoutEdit: { expected, layouts } })
  expect(res.status).toBe(200)
  const after = await loadCommunityManifest(space.id)
  expect(after.plugins).toEqual(before.plugins)
  expect(after.portal).toMatchObject({ ...expected, layouts })
})

it('preserves appearance when a pre-instance home opts into the grid', async () => {
  const space = await community()
  const manifest = await loadCommunityManifest(space.id)
  const skin = { primary: '#f97316' }
  // The old format stores a portal list but no stable instance IDs.
  manifest.portal = { modules: manifest.portal!.modules.map((module) => ({ ...module, id: '' })), skin }
  await saveCommunityManifest(space.id, manifest)
  const before = await loadCommunityManifest(space.id)
  const expected = { modules: legacyPortalModules(before, 'community'), skin }
  const response = await patch('communities', space.id, { layoutEdit: { expected, layouts: empty } })
  expect(response.status).toBe(200)
  expect((await loadCommunityManifest(space.id)).portal?.skin).toEqual(skin)
})

it('rejects_invalid_placement', async () => {
  const space = await community()
  const expected = await savePortalConfig(space.id, { modules: [header, intro] }, 'alice')
  for (const desktop of [
    [place, { ...place, y: 1 }],
    [{ ...place, x: 10 }],
    [place, { ...place, moduleId: 'intro' }],
    [{ ...place, moduleId: 'missing' }],
    [{ ...place, y: 200 }],
  ]) {
    expect((await patch('communities', space.id, { layoutEdit: { expected, layouts: { ...empty, desktop } } })).status).toBe(400)
  }
  expect((await loadCommunityManifest(space.id)).portal).toEqual(expected)
})

it('rejects_stale_layout_write', async () => {
  const space = await community()
  const expected = await savePortalConfig(space.id, { modules: [header] }, 'alice')
  const layouts = { desktop: [place], mobile: [] }
  expect((await patch('communities', space.id, { layoutEdit: { expected, layouts } })).status).toBe(200)
  expect((await patch('communities', space.id, { layoutEdit: { expected, layouts: empty } })).status).toBe(409)
  expect((await loadCommunityManifest(space.id)).portal?.layouts).toEqual(layouts)
})

it('can revert a confirmed layout to the legacy list without deleting modules', async () => {
  const space = await community()
  const expected = await savePortalConfig(space.id, { modules: [header, intro] }, 'alice')
  const init = await patch('communities', space.id, { layoutEdit: { expected, layouts: { desktop: [place], mobile: [] } } })
  expect(init.status).toBe(200)
  const current = (await init.json()).portal
  expect((await patch('communities', space.id, { layoutEdit: { expected: current, layouts: null } })).status).toBe(200)
  expect((await loadCommunityManifest(space.id)).portal).toEqual(expected)
})

it('preserves layouts on ordinary saves and removes references to deleted modules', async () => {
  const space = await community()
  const expected = await savePortalConfig(space.id, { modules: [header, intro] }, 'alice')
  const layoutEdit = { expected, layouts: { desktop: [place, { ...place, moduleId: 'intro', x: 4 }], mobile: [place] } }
  expect((await patch('communities', space.id, { layoutEdit })).status).toBe(200)
  const res = await patch('communities', space.id, { portal: { modules: [header], layouts: empty } })
  expect(res.status).toBe(200)
  expect((await loadCommunityManifest(space.id)).portal?.layouts).toEqual({ desktop: [place], mobile: [place] })
})

it('does not lose valid stored placements when one module reference no longer exists', () => {
  const portal = normalizePortalConfig({ modules: [header], layouts: { desktop: [place, { ...place, moduleId: 'missing', x: 4 }], mobile: [] } })
  expect(portal?.layouts).toEqual({ desktop: [place], mobile: [] })
})

it('requires the existing manager or home owner permission to save placements', async () => {
  const space = await community()
  await addMember(space.id, 'bob')
  const home = await createHome({ owner: 'alice', name: 'Alice Home' })
  const body = { layoutEdit: { expected: { modules: [] }, layouts: empty } }
  expect((await patch('communities', space.id, body, 'bob')).status).toBe(403)
  expect((await patch('homes', home.id, body, 'bob')).status).toBe(404)
  expect((await loadCommunityManifest(space.id)).portal?.layouts).toBeUndefined()
  expect((await loadCommunityManifest(home.id)).portal?.layouts).toBeUndefined()
})

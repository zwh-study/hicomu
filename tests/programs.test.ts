import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { createCommunity, getMembership } from '../lib/communities'
import { loadCommunityManifest } from '../lib/plugins/host'
import { loadPortalStreams, resolvePortalModules, savePortalConfig } from '../lib/portal'
import { installPlugin } from '../lib/plugins/host'
import {
  canRunProgram,
  getProgram,
  getProgramVersion,
  importProgram,
  listProgramMetas,
  reviewProgram,
  setProgramHidden,
  submitProgram,
} from '../lib/programs'
import { applyOps, importProgramData, namespaceOf } from '../lib/program-data'
import { applySharedOp, sharedSnapshotFor } from '../lib/program-shared'

let dir: string
let spaceId: string
let aliceId: string
let communitySpace: Awaited<ReturnType<typeof createCommunity>>

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-programs-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  const community = await createCommunity({
    owner: 'alice',
    name: 'Programs Test',
    slug: 'programs-test',
    templateId: 'blank',
  })
  communitySpace = community
  spaceId = community.id
  await installPlugin(spaceId, 'programs')
  aliceId = (await findUser('alice'))!.username
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

const HTML = '<!doctype html><html><body>hello</body></html>'

describe('programs kernel', () => {
  it('submits into pending without touching live, then approves', async () => {
    const submitted = await submitProgram(spaceId, aliceId, { title: 'Hello', html: HTML })
    expect(submitted).toEqual({ ok: true, unchanged: false })
    expect(await getProgramVersion(spaceId, (await listProgramMetas(spaceId))[0].id, 'live')).toBeNull()

    const meta = (await listProgramMetas(spaceId))[0]
    expect(meta.pending).toMatchObject({ title: 'Hello', bytes: Buffer.byteLength(HTML) })

    expect(await reviewProgram(spaceId, meta.id, 'approve', aliceId)).toEqual({ ok: true })
    const approved = await getProgram(spaceId, meta.id)
    expect(approved?.live?.title).toBe('Hello')
    expect(approved?.pending).toBeUndefined()

    // Editing after approval creates a pending version and leaves live as it was.
    const edited = '<!doctype html><html><body>v2</body></html>'
    expect(await submitProgram(spaceId, aliceId, { id: meta.id, title: 'Hello', html: edited })).toEqual({
      ok: true,
      unchanged: false,
    })
    const both = await getProgram(spaceId, meta.id)
    expect(both?.live?.html).toBe(HTML)
    expect(both?.pending?.html).toBe(edited)
  })

  it('rejects with a reason and keeps the live version', async () => {
    await submitProgram(spaceId, aliceId, { title: 'Hello', html: HTML })
    const id = (await listProgramMetas(spaceId))[0].id
    await reviewProgram(spaceId, id, 'approve', aliceId)
    await submitProgram(spaceId, aliceId, { id, title: 'Bad', html: HTML + ' ' })
    expect(await reviewProgram(spaceId, id, 'reject', aliceId, '不可以')).toEqual({ ok: true })
    const program = await getProgram(spaceId, id)
    expect(program?.pending).toBeUndefined()
    expect(program?.live?.title).toBe('Hello')
    expect(program?.lastReview).toMatchObject({ status: 'rejected', reason: '不可以', title: 'Bad' })
  })

  it('rejects another author editing or replacing someone else’s program', async () => {
    await submitProgram(spaceId, aliceId, { title: 'Hello', html: HTML })
    const id = (await listProgramMetas(spaceId))[0].id
    expect(await submitProgram(spaceId, 'bob', { id, title: 'Mine', html: HTML })).toEqual({
      ok: false,
      error: '这不是你的小程序',
    })
  })

  it('treats a category-only change as a live metadata edit', async () => {
    await submitProgram(spaceId, aliceId, { title: 'Hello', html: HTML, category: 'other' })
    const id = (await listProgramMetas(spaceId))[0].id
    await reviewProgram(spaceId, id, 'approve', aliceId)
    expect(
      await submitProgram(spaceId, aliceId, { id, title: 'Hello', html: HTML, category: 'tool' }),
    ).toEqual({ ok: true, unchanged: false, categoryOnly: true })
    const program = await getProgram(spaceId, id)
    expect(program?.live?.category).toBe('tool')
    expect(program?.pending).toBeUndefined()
  })

  it('hides and restores without deleting, and canRun follows the state', async () => {
    await submitProgram(spaceId, aliceId, { title: 'Hello', html: HTML })
    const id = (await listProgramMetas(spaceId))[0].id
    await reviewProgram(spaceId, id, 'approve', aliceId)
    const program = (await getProgram(spaceId, id))!
    expect(canRunProgram(program, 'bob', false)).toBe(true)

    await setProgramHidden(spaceId, id, true, 'alice')
    const hidden = (await getProgram(spaceId, id))!
    expect(hidden.hiddenAt).toBeTypeOf('number')
    expect(canRunProgram(hidden, 'bob', false)).toBe(false)
    expect(canRunProgram(hidden, 'bob', true)).toBe(true)
    expect(canRunProgram(hidden, aliceId, false)).toBe(true)

    await setProgramHidden(spaceId, id, false, 'alice')
    expect((await getProgram(spaceId, id))?.hiddenAt).toBeUndefined()
  })

  it('feeds the HC home shelf, newest first and without hidden programs', async () => {
    await submitProgram(spaceId, aliceId, { title: 'Old', html: HTML, category: 'casual' })
    await submitProgram(spaceId, aliceId, { title: 'New', html: HTML + ' ', category: 'tool' })
    const metas = await listProgramMetas(spaceId)
    for (const meta of metas) await reviewProgram(spaceId, meta.id, 'approve', aliceId)
    const newId = metas.find((meta) => meta.pending?.title === 'New')!.id

    await savePortalConfig(
      spaceId,
      { preset: 'hc', modules: [{ pluginId: 'programs', mode: 'stream', title: '小程序', limit: 8 }] },
      aliceId,
    )
    const manifest = await loadCommunityManifest(spaceId)
    const modules = resolvePortalModules(manifest, [], 'community')
    const viewer = (await findUser('alice'))!
    const membership = await getMembership(spaceId, 'alice')
    const streams = await loadPortalStreams({
      community: communitySpace,
      viewer,
      membership,
      modules,
    })
    expect(streams).toHaveLength(1)
    expect(streams[0].items.map((item) => item.title)).toEqual(['New', 'Old'])
    expect(streams[0].items[0].href).toBe(`/c/programs-test/programs/${newId}`)
  })

  it('keeps newest-first ordering when two changes share a millisecond', async () => {
    // Two submissions in the same millisecond used to tie on updatedAt, so the shelf
    // fell back to insertion order and showed the older program above the newer one.
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T12:00:00.000Z'))
    try {
      await submitProgram(spaceId, aliceId, { title: 'Old', html: HTML, category: 'casual' })
      await submitProgram(spaceId, aliceId, { title: 'New', html: HTML + ' ', category: 'tool' })
      const metas = await listProgramMetas(spaceId)
      expect(metas.map((meta) => meta.pending?.title)).toEqual(['New', 'Old'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('imports the same program only once', async () => {
    const program = {
      id: 'old-1',
      owner: aliceId,
      live: { title: 'Old', html: HTML, ts: 1, bytes: HTML.length },
      updatedAt: 1,
    }
    expect(await importProgram(spaceId, program)).toBe('imported')
    expect(await importProgram(spaceId, program)).toBe('skipped')
    expect(await listProgramMetas(spaceId)).toHaveLength(1)
  })
})

describe('program storage', () => {
  it('keeps personal cells per person and per program', async () => {
    expect(await applyOps(spaceId, aliceId, 'p1', { set: { k: 'v' } })).toEqual({ ok: true, used: 2 })
    expect(await namespaceOf(spaceId, aliceId, 'p1')).toEqual({ k: 'v' })
    expect(await namespaceOf(spaceId, aliceId, 'p2')).toEqual({})
    expect(await namespaceOf(spaceId, 'bob', 'p1')).toEqual({})
    expect(await applyOps(spaceId, aliceId, 'p1', { remove: ['k'] })).toEqual({ ok: true, used: 0 })
  })

  it('refuses oversized cells and keeps the old data', async () => {
    await applyOps(spaceId, aliceId, 'p1', { set: { keep: 'yes' } })
    const huge = 'x'.repeat(1024 * 1024 + 1)
    const result = await applyOps(spaceId, aliceId, 'p1', { set: { huge } })
    expect(result.ok).toBe(false)
    expect(await namespaceOf(spaceId, aliceId, 'p1')).toEqual({ keep: 'yes' })
  })

  it('imports data cells idempotently', async () => {
    expect(await importProgramData(spaceId, { [aliceId]: { p1: { a: '1' } } })).toBe(1)
    expect(await importProgramData(spaceId, { [aliceId]: { p1: { a: '2' }, p2: { b: '3' } } })).toBe(1)
    expect(await namespaceOf(spaceId, aliceId, 'p1')).toEqual({ a: '1' })
    expect(await namespaceOf(spaceId, aliceId, 'p2')).toEqual({ b: '3' })
  })

  it('records who wrote shared items but only exposes mine', async () => {
    await submitProgram(spaceId, aliceId, { title: 'Shared', html: HTML })
    const id = (await listProgramMetas(spaceId))[0].id
    await reviewProgram(spaceId, id, 'approve', aliceId)

    expect(
      await applySharedOp(spaceId, id, 'alice', { op: 'append', key: 'board', value: 'hi' }),
    ).toMatchObject({ ok: true })
    const bobView = await sharedSnapshotFor(spaceId, id, 'bob')
    expect(bobView.lists.board?.[0]).toMatchObject({ v: 'hi', mine: false })
    const aliceView = await sharedSnapshotFor(spaceId, id, 'alice')
    expect(aliceView.lists.board?.[0]).toMatchObject({ v: 'hi', mine: true })
  })
})

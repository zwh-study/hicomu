import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { addMember, createCommunity, getCommunityById, updateSpace } from '../lib/communities'
import { signSession } from '../lib/auth'
import { installPlugin } from '../lib/plugins/host'
import { listPublicExplore } from '../lib/explore'
import { getProgram, setProgramExplore } from '../lib/programs'
import { GET as listRoute, POST as submitRoute } from '../app/api/communities/[id]/programs/route'
import { GET as htmlRoute } from '../app/api/communities/[id]/programs/[programId]/html/route'
import { POST as reviewRoute } from '../app/api/communities/[id]/programs/[programId]/review/route'

let dir: string
let spaceId: string
let programId: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-program-explore-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
  const community = await createCommunity({
    owner: 'alice',
    name: 'Programs',
    slug: 'program-explore',
    visibility: 'public',
  })
  spaceId = community.id
  await addMember(spaceId, 'bob')
  await installPlugin(spaceId, 'programs')
  await submitRoute(
    send(`/api/communities/${spaceId}/programs`, 'POST', { title: 'Hello', html: '<html>hi</html>' }, 'bob'),
    ctx(),
  )
  const list = (await (await listRoute(
    req(`/api/communities/${spaceId}/programs`, { headers: { cookie: cookie('bob') } }),
    ctx(),
  )).json()) as { mine: Array<{ id: string }> }
  programId = list.mine[0].id
  await reviewRoute(
    send(`/api/communities/${spaceId}/programs/${programId}/review`, 'POST', { action: 'approve' }, 'alice'),
    programCtx(),
  )
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

function req(url: string, init?: RequestInit): Request {
  return new Request(`http://localhost${url}`, init)
}
function cookie(username: string): string {
  return `hicomu_session=${encodeURIComponent(signSession(username))}`
}
function send(url: string, method: string, body: unknown, username: string): Request {
  return req(url, {
    method,
    headers: { 'content-type': 'application/json', cookie: cookie(username) },
    body: JSON.stringify(body),
  })
}
const ctx = () => ({ params: Promise.resolve({ id: spaceId }) })
const programCtx = () => ({ params: Promise.resolve({ id: spaceId, programId }) })
const explore = (username: string, action: 'explore' | 'unexplore') =>
  reviewRoute(
    send(`/api/communities/${spaceId}/programs/${programId}/review`, 'POST', { action }, username),
    programCtx(),
  )

describe('programs on explore', () => {
  it('lets the author publish their own program and take it back', async () => {
    expect((await listPublicExplore()).filter((item) => item.program)).toEqual([])

    // The author controls their own program's placement; an unrelated member cannot.
    expect((await explore('carol', 'explore')).status).toBe(403)
    expect((await explore('bob', 'explore')).status).toBe(200)

    const items = (await listPublicExplore()).filter((item) => item.program)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id: programId,
      pluginId: 'programs',
      href: `/explore/programs/program-explore/${programId}`,
      communityHref: `/c/program-explore/programs/${programId}`,
      spaceName: 'Programs',
      program: { title: 'Hello' },
    })
    // The author is not exposed; the community is the public face.
    expect(items[0].authorName).toBe('Programs')

    expect((await explore('bob', 'unexplore')).status).toBe(200)
    expect((await listPublicExplore()).filter((item) => item.program)).toEqual([])
  })

  it('also lets a moderator publish someone else’s program', async () => {
    expect((await explore('alice', 'explore')).status).toBe(200)
    expect((await listPublicExplore()).some((item) => item.program)).toBe(true)
    expect((await explore('alice', 'unexplore')).status).toBe(200)
    expect((await listPublicExplore()).some((item) => item.program)).toBe(false)
  })

  it('refuses to publish a program whose community is private', async () => {
    await updateSpace(spaceId, (space) => {
      space.visibility = 'private'
    })
    expect((await explore('alice', 'explore')).status).toBe(409)
    expect((await getCommunityById(spaceId))?.visibility).toBe('private')
  })

  it('stops listing once the program is hidden or the community turns private', async () => {
    await explore('alice', 'explore')
    expect((await listPublicExplore()).some((item) => item.program)).toBe(true)

    await reviewRoute(
      send(`/api/communities/${spaceId}/programs/${programId}/review`, 'POST', { action: 'hide' }, 'alice'),
      programCtx(),
    )
    expect((await listPublicExplore()).some((item) => item.program)).toBe(false)

    await reviewRoute(
      send(`/api/communities/${spaceId}/programs/${programId}/review`, 'POST', { action: 'restore' }, 'alice'),
      programCtx(),
    )
    expect((await listPublicExplore()).some((item) => item.program)).toBe(true)

    await updateSpace(spaceId, (space) => {
      space.visibility = 'private'
    })
    expect((await listPublicExplore()).some((item) => item.program)).toBe(false)
  })

  it('lets a non-member run a published program but not a members-only one', async () => {
    const before = await htmlRoute(
      req(`/api/communities/${spaceId}/programs/${programId}/html`, { headers: { cookie: cookie('carol') } }),
      programCtx(),
    )
    expect(before.status).toBe(403)

    await setProgramExplore(spaceId, programId, true, 'alice')
    const after = await htmlRoute(
      req(`/api/communities/${spaceId}/programs/${programId}/html`, { headers: { cookie: cookie('carol') } }),
      programCtx(),
    )
    expect(after.status).toBe(200)
    expect(await after.json()).toMatchObject({ html: '<html>hi</html>', slot: 'live' })

    // A guest may run it too (no cookie at all).
    const guest = await htmlRoute(
      req(`/api/communities/${spaceId}/programs/${programId}/html`),
      programCtx(),
    )
    expect(guest.status).toBe(200)

    // Pending previews are never public.
    const pending = await htmlRoute(
      req(`/api/communities/${spaceId}/programs/${programId}/html?v=pending`, {
        headers: { cookie: cookie('carol') },
      }),
      programCtx(),
    )
    expect(pending.status).toBe(403)

    const program = await getProgram(spaceId, programId)
    expect(program?.exploreAt).toBeGreaterThan(0)
  })
})

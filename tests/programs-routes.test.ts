import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { addMember, createCommunity } from '../lib/communities'
import { signSession } from '../lib/auth'
import { installPlugin } from '../lib/plugins/host'
import { GET as listRoute, POST as submitRoute } from '../app/api/communities/[id]/programs/route'
import { GET as htmlRoute } from '../app/api/communities/[id]/programs/[programId]/html/route'
import { POST as reviewRoute } from '../app/api/communities/[id]/programs/[programId]/review/route'
import { GET as storeGet, POST as storePost } from '../app/api/communities/[id]/programs/[programId]/store/route'

let dir: string
let spaceId: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-program-routes-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  const community = await createCommunity({ owner: 'alice', name: 'Programs', slug: 'programs-routes' })
  spaceId = community.id
  await addMember(spaceId, 'bob')
  await installPlugin(spaceId, 'programs')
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

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const programCtx = (id: string, programId: string) => ({ params: Promise.resolve({ id, programId }) })

describe('program routes', () => {
  it('submits, previews, reviews and serves HTML as JSON', async () => {
    expect((await listRoute(req(`/api/communities/${spaceId}/programs`, { headers: { cookie: cookie('bob') } }), ctx(spaceId))).status).toBe(200)

    const submitted = await submitRoute(
      send(`/api/communities/${spaceId}/programs`, 'POST', { title: 'Hello', html: '<html>hi</html>' }, 'bob'),
      ctx(spaceId),
    )
    expect(submitted.status).toBe(200)

    const list = (await (await listRoute(
      req(`/api/communities/${spaceId}/programs`, { headers: { cookie: cookie('bob') } }),
      ctx(spaceId),
    )).json()) as { mine: Array<{ id: string }> }
    const programId = list.mine[0].id

    // No live version yet; the author may preview pending, a moderator may too.
    expect(
      (
        await htmlRoute(
          req(`/api/communities/${spaceId}/programs/${programId}/html`, { headers: { cookie: cookie('bob') } }),
          programCtx(spaceId, programId),
        )
      ).status,
    ).toBe(404)
    const pending = await htmlRoute(
      req(`/api/communities/${spaceId}/programs/${programId}/html?v=pending`, {
        headers: { cookie: cookie('bob') },
      }),
      programCtx(spaceId, programId),
    )
    expect(pending.status).toBe(200)
    expect(await pending.json()).toMatchObject({ html: '<html>hi</html>', canExternal: false })

    // A member cannot review; the owner can.
    expect(
      (
        await reviewRoute(
          send(`/api/communities/${spaceId}/programs/${programId}/review`, 'POST', { action: 'approve' }, 'bob'),
          programCtx(spaceId, programId),
        )
      ).status,
    ).toBe(403)
    expect(
      (
        await reviewRoute(
          send(`/api/communities/${spaceId}/programs/${programId}/review`, 'POST', { action: 'approve' }, 'alice'),
          programCtx(spaceId, programId),
        )
      ).status,
    ).toBe(200)

    const live = await htmlRoute(
      req(`/api/communities/${spaceId}/programs/${programId}/html`, { headers: { cookie: cookie('bob') } }),
      programCtx(spaceId, programId),
    )
    expect(live.status).toBe(200)
    expect(live.headers.get('content-type')).toContain('application/json')
  })

  it('keeps personal storage private and refuses non-members', async () => {
    await submitRoute(
      send(`/api/communities/${spaceId}/programs`, 'POST', { title: 'Hello', html: '<html>hi</html>' }, 'bob'),
      ctx(spaceId),
    )
    const list = (await (await listRoute(
      req(`/api/communities/${spaceId}/programs`, { headers: { cookie: cookie('bob') } }),
      ctx(spaceId),
    )).json()) as { mine: Array<{ id: string }> }
    const programId = list.mine[0].id
    await reviewRoute(
      send(`/api/communities/${spaceId}/programs/${programId}/review`, 'POST', { action: 'approve' }, 'alice'),
      programCtx(spaceId, programId),
    )

    expect(
      (
        await storePost(
          send(`/api/communities/${spaceId}/programs/${programId}/store`, 'POST', { set: { secret: 'bob' } }, 'bob'),
          programCtx(spaceId, programId),
        )
      ).status,
    ).toBe(200)
    const bobData = (await (await storeGet(
      req(`/api/communities/${spaceId}/programs/${programId}/store`, { headers: { cookie: cookie('bob') } }),
      programCtx(spaceId, programId),
    )).json()) as { values: Record<string, string> }
    expect(bobData.values).toEqual({ secret: 'bob' })
    const aliceData = (await (await storeGet(
      req(`/api/communities/${spaceId}/programs/${programId}/store`, { headers: { cookie: cookie('alice') } }),
      programCtx(spaceId, programId),
    )).json()) as { values: Record<string, string> }
    expect(aliceData.values).toEqual({})

    await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
    expect(
      (
        await listRoute(
          req(`/api/communities/${spaceId}/programs`, { headers: { cookie: cookie('carol') } }),
          ctx(spaceId),
        )
      ).status,
    ).toBe(404)
  })
})

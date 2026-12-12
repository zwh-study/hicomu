import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  activeAnnouncement,
  getAnnouncement,
  importAnnouncementLegacy,
  saveAnnouncement,
} from '../lib/announcement'
import { createUser } from '../lib/users'
import { signSession } from '../lib/auth'
import { expectedDeployToken } from '../lib/boot'
import { GET as getAnnouncementRoute, POST as postAnnouncementRoute } from '../app/api/announcement/route'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-announcement-'))
  process.env.HICOMU_DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('site announcement', () => {
  it('keeps a draft private and publishes only enabled announcements', async () => {
    const draft = await saveAnnouncement({
      actor: 'root',
      title: '维护通知',
      body: '今晚停服',
      enabled: false,
    })
    expect(draft.enabled).toBe(false)
    expect(await getAnnouncement()).toMatchObject({ title: '维护通知' })
    expect(await activeAnnouncement()).toBeNull()

    await saveAnnouncement({
      actor: 'root',
      title: '维护通知',
      body: '今晚停服',
      enabled: true,
    })
    expect(await activeAnnouncement()).toMatchObject({ title: '维护通知', enabled: true })
  })

  it('validates title/body and leaves an existing announcement untouched on import', async () => {
    await expect(
      saveAnnouncement({ actor: 'root', title: '  ', body: 'x', enabled: true }),
    ).rejects.toThrow('invalid_title')
    await expect(
      saveAnnouncement({ actor: 'root', title: 'x', body: '', enabled: true }),
    ).rejects.toThrow('invalid_body')

    await saveAnnouncement({ actor: 'root', title: '现有', body: '正文', enabled: true })
    expect(
      await importAnnouncementLegacy({
        title: '旧公告',
        body: '旧正文',
        updatedAt: 1,
        updatedBy: 'hc-migration',
      }),
    ).toBe(false)
    expect((await getAnnouncement())?.title).toBe('现有')
  })

  it('returns the active announcement only to signed-in users from GET /api/announcement', async () => {
    await createUser({
      username: 'alice',
      password: 'password123',
      displayName: 'Alice',
      avatarColor: '#3b82f6',
    })
    await saveAnnouncement({
      actor: 'root',
      title: '仅注册可见公告',
      body: '欢迎注册用户',
      enabled: true,
    })

    const guestRes = await getAnnouncementRoute(new Request('http://localhost/api/announcement'))
    expect(guestRes.status).toBe(200)
    const guestJson = (await guestRes.json()) as { announcement: unknown; bootId: string }
    expect(guestJson.announcement).toBeNull()
    expect(typeof guestJson.bootId).toBe('string')
    expect(guestJson.bootId.length).toBeGreaterThan(0)

    const token = encodeURIComponent(signSession('alice'))
    const authedRes = await getAnnouncementRoute(
      new Request('http://localhost/api/announcement', {
        headers: { cookie: `hicomu_session=${token}` },
      }),
    )
    expect(authedRes.status).toBe(200)
    expect(await authedRes.json()).toMatchObject({
      announcement: { title: '仅注册可见公告', body: '欢迎注册用户', enabled: true },
      bootId: guestJson.bootId,
    })

    // deploy.sh triggers a 10s pre-restart countdown notice via x-deploy-token
    const triggerRes = await postAnnouncementRoute(
      new Request('http://localhost/api/announcement', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-deploy-token': expectedDeployToken(),
        },
        body: JSON.stringify({ seconds: 10 }),
      }),
    )
    expect(triggerRes.status).toBe(200)
    const afterTrigger = (await (
      await getAnnouncementRoute(
        new Request('http://localhost/api/announcement', {
          headers: { cookie: `hicomu_session=${token}` },
        }),
      )
    ).json()) as { restartInSeconds: number | null }
    expect(afterTrigger.restartInSeconds).toBeGreaterThan(0)
    expect(afterTrigger.restartInSeconds).toBeLessThanOrEqual(10)
  })
})

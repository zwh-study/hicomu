import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const run = promisify(execFile)
const SCRIPT = path.resolve('scripts/migrate-hc.mjs')
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

let root: string
let hcDir: string
let destDir: string

async function writeJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(value, null, 2))
}

async function migrate(extra: string[] = []) {
  const report = path.join(root, `report-${Math.random().toString(36).slice(2)}.json`)
  const { stdout } = await run(process.execPath, [
    SCRIPT,
    '--from',
    hcDir,
    '--data',
    destDir,
    '--report',
    report,
    ...extra,
  ])
  return { stdout, report: JSON.parse(await readFile(report, 'utf8')) }
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'hicomu-migrate-'))
  hcDir = path.join(root, 'hc')
  destDir = path.join(root, 'dest')
  await mkdir(path.join(hcDir, 'qa-media'), { recursive: true })
  await mkdir(destDir, { recursive: true })

  await writeJson(path.join(hcDir, 'users.json'), {
    users: [
      {
        username: 'zwh2',
        salt: 'a'.repeat(32),
        hash: 'b'.repeat(128),
        role: 'admin',
        avatarColor: '#FFB74D',
        createdAt: 1000,
        lastSeenAt: 2000,
        altOf: 'zwh1',
      },
      {
        username: '测试用户1',
        displayName: '鼠',
        salt: 'c'.repeat(32),
        hash: 'd'.repeat(128),
        createdAt: 1500,
      },
    ],
  })
  await writeJson(path.join(hcDir, 'blog.json'), {
    posts: [
      {
        id: 'post-1',
        title: '旧的博客',
        content: '看图\n![图片](/api/blog/image?id=img-1)\n完',
        author: 'zwh2',
        visibility: 'public',
        category: 'fiction',
        ts: 1100,
      },
      {
        id: 'post-private',
        title: '私密日记',
        content: '只有作者能看',
        author: 'zwh2',
        visibility: 'private',
        ts: 1150,
      },
    ],
  })
  await writeJson(path.join(hcDir, 'blog-images.json'), {
    images: [{ id: 'img-1', owner: 'zwh2', data: `data:image/png;base64,${PNG.toString('base64')}`, ts: 1100 }],
  })
  await writeJson(path.join(hcDir, 'qa.json'), {
    questions: [
      {
        id: 'qa-1',
        content: '这是问题',
        category: 'love',
        featuredAt: 1250,
        ts: 1200,
        images: ['qa-1.png'],
        answers: [{ id: 'ans-1', content: '这是回答', ts: 1300 }],
      },
    ],
  })
  await writeFile(path.join(hcDir, 'qa-media', 'qa-1.png'), PNG)
  await writeJson(path.join(hcDir, 'announcement.json'), {
    announcement: { text: '旧站公告', updatedAt: 1700, version: 3 },
    confirmed: { zwh2: 3 },
  })
  await writeJson(path.join(hcDir, 'blog-social.json'), {
    comments: {
      'post-1': [{ id: 'comment-1', author: 'zwh2', content: '写得好', ts: 1160 }],
    },
    likes: { 'post-1': ['zwh2', '测试用户1'] },
    follows: { zwh2: ['post-1'] },
  })
  await writeJson(path.join(hcDir, 'chat-room.json'), {
    messages: [
      { id: 'chat-1', nickname: 'zwh2', content: 'hello', ts: 1600 },
      { id: 'chat-2', nickname: '张宝', content: 'bot', ts: 1601 },
      {
        id: 'chat-3',
        nickname: 'zwh2',
        content: '',
        ts: 1602,
        images: [`data:image/png;base64,${PNG.toString('base64')}`],
      },
      { id: 'chat-4', nickname: 'zwh2', content: 'recalled', ts: 1603, recalled: true },
      { id: 'chat-5', nickname: 'zwh2', content: 'expired', ts: 1604, imagesExpired: true },
      {
        id: 'chat-6',
        nickname: 'zwh2',
        content: 'quoted',
        ts: 1605,
        quote: { id: 'chat-1', nickname: 'zwh2', content: 'hello', ts: 1600 },
      },
      { id: 'chat-7', nickname: 'zwh2', content: '', ts: 1606, imagesExpired: true },
    ],
  })
  await writeJson(path.join(hcDir, 'programs.json'), {
    programs: [
      {
        id: 'prog-1',
        owner: '测试用户1',
        updatedAt: 1400,
        live: { title: '小玩意', html: '<html><body>hi</body></html>', category: 'casual', ts: 1400, bytes: 26 },
      },
    ],
  })
  await writeJson(path.join(hcDir, 'program-data.json'), {
    users: { 测试用户1: { 'prog-1': { best: '42' } } },
  })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('migrate-hc', () => {
  it('rebuilds users, community, content and programs; passwords survive', async () => {
    const { report } = await migrate()
    expect(report.users.imported).toBe(2)
    expect(report.users.archive).toBe('hc_archive')
    expect(report.users.altOfDropped).toEqual([{ username: 'zwh2', altOf: 'zwh1' }])
    expect(report.content.blog).toBe(2)
    expect(report.content.comments).toBe(1)
    expect(report.content.likes).toBe(2)
    expect(report.content.follows).toBe(1)
    expect(report.announcement).toBe('imported-draft')
    expect(report.content.blogSkipped).toBe(0)
    expect(report.content.blogVisibility).toEqual({ public: 1, secret: 0, private: 1, custom: 0 })
    expect(report.content.qaQuestions).toBe(1)
    expect(report.content.qaAnswers).toBe(1)
    expect(report.content.chat).toBe(5)
    expect(report.content.chatSkippedRecalled).toBe(1)
    expect(report.content.chatSkippedEmpty).toBe(1)
    expect(report.content.chatLegacy).toBe(1)
    expect(report.programs.imported).toBe(1)

    const users = JSON.parse(await readFile(path.join(destDir, 'users.json'), 'utf8')).users
    const admin = users.find((user: { username: string }) => user.username === 'zwh2')
    expect(admin).toMatchObject({
      displayName: 'zwh2',
      passwordSalt: 'a'.repeat(32),
      passwordHash: 'b'.repeat(128),
      siteRole: 'admin',
      avatarColor: '#ffb74d',
    })
    const renamed = users.find((user: { displayName: string }) => user.displayName === '鼠')
    expect(renamed.username).toBe('hc_1')
    expect(renamed.loginAliases).toEqual(['测试用户1'])
    expect(users.find((user: { displayName: string }) => user.displayName === 'HC 迁移归档').username).toBe(
      'hc_archive',
    )

    const spaces = JSON.parse(await readFile(path.join(destDir, 'spaces.json'), 'utf8')).spaces
    expect(spaces).toHaveLength(1)
    expect(spaces[0]).toMatchObject({ slug: 'hc', visibility: 'private', ownerUsername: 'zwh2', templateId: 'hc' })
    const spaceId = spaces[0].id

    const manifest = JSON.parse(
      await readFile(path.join(destDir, 'spaces', spaceId, 'manifest.json'), 'utf8'),
    )
    expect(manifest.joinPluginId).toBe('invite-code')
    expect(manifest.portal.modules.map((module: { pluginId: string }) => module.pluginId)).toEqual([
      'space-header',
      'blog',
      'qa',
      'blog',
      'programs',
      'blog',
      'chat',
    ])

    const members = JSON.parse(
      await readFile(path.join(destDir, 'spaces', spaceId, 'members.json'), 'utf8'),
    ).members
    expect(members.find((member: { username: string }) => member.username === 'zwh2').role).toBe('owner')
    expect(members).toHaveLength(2)

    const blogEvents = (await readFile(path.join(destDir, 'spaces', spaceId, 'content', 'blog.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(blogEvents).toHaveLength(3)
    const privatePost = blogEvents.find((event) => event.item.id === 'post-private')!.item
    expect(privatePost.visibility).toBe('author')
    const publicPost = blogEvents.find((event) => event.item.id === 'post-1')!.item
    expect(publicPost.visibility).toBe('members')
    expect(publicPost.category).toBe('fiction')
    const comment = blogEvents.find((event) => event.item.id === 'comment-1')!.item
    expect(comment).toMatchObject({
      parentId: 'post-1',
      authorUsername: 'zwh2',
      visibility: 'members',
      body: '写得好',
    })
    const social = JSON.parse(
      await readFile(path.join(destDir, 'spaces', spaceId, 'blog-social.json'), 'utf8'),
    )
    expect(social.likes['post-1']).toEqual(['zwh2', 'hc_1'])
    expect(social.follows.zwh2).toEqual(['post-1'])
    const announcement = JSON.parse(await readFile(path.join(destDir, 'announcement.json'), 'utf8'))
    expect(announcement.announcement).toMatchObject({
      title: '站点公告',
      body: '旧站公告',
      enabled: false,
      updatedAt: 1700,
    })
    const body = publicPost.body
    expect(body).not.toContain('/api/blog/image')
    expect(body).toMatch(new RegExp(`/api/media/${spaceId}/[a-f0-9-]+\\.png`))
    const mediaFile = body.match(new RegExp(`/api/media/${spaceId}/([a-f0-9-]+\\.png)`))![1]
    expect((await readFile(path.join(destDir, 'spaces', spaceId, 'media', mediaFile))).length).toBe(PNG.length)

    const qaEvents = (await readFile(path.join(destDir, 'spaces', spaceId, 'content', 'qa.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(qaEvents).toHaveLength(2)
    expect(qaEvents[0].item.anonymous).toBe(true)
    expect(qaEvents[0].item.authorUsername).toBe('hc_archive')
    expect(qaEvents[0].item.category).toBe('love')
    expect(qaEvents[0].item.featuredAt).toBe(1250)
    expect(qaEvents[0].item.media[0]).toMatch(new RegExp(`^/api/media/${spaceId}/`))

    const chat = (await readFile(path.join(destDir, 'spaces', spaceId, 'chat.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(chat).toHaveLength(5)
    expect(chat.find((message) => message.id === 'chat-2')).toMatchObject({
      from: 'hc_archive',
      legacyFrom: '张宝',
      body: 'bot',
    })
    const imageMessage = chat.find((message) => message.id === 'chat-3')!
    expect(imageMessage.media[0]).toMatch(new RegExp(`^/api/media/${spaceId}/`))
    expect(chat.find((message) => message.id === 'chat-6').quote).toMatchObject({
      author: 'zwh2',
      excerpt: 'hello',
    })
    expect(chat.some((message) => message.id === 'chat-4')).toBe(false)

    const programs = JSON.parse(
      await readFile(path.join(destDir, 'spaces', spaceId, 'programs.json'), 'utf8'),
    ).programs
    expect(programs[0]).toMatchObject({ id: 'prog-1', owner: 'hc_1', live: { title: '小玩意' } })
    const programData = JSON.parse(
      await readFile(path.join(destDir, 'spaces', spaceId, 'program-data.json'), 'utf8'),
    )
    expect(programData.users['hc_1']['prog-1']).toEqual({ best: '42' })
  })

  it('is idempotent across re-runs', async () => {
    await migrate()
    const { report } = await migrate()
    expect(report.users.imported).toBe(0)
    expect(report.content.blog).toBe(0)
    expect(report.content.qaQuestions).toBe(0)
    expect(report.programs.imported).toBe(0)

    const users = JSON.parse(await readFile(path.join(destDir, 'users.json'), 'utf8')).users
    expect(users).toHaveLength(3)
    const spaces = JSON.parse(await readFile(path.join(destDir, 'spaces.json'), 'utf8')).spaces
    const spaceId = spaces[0].id
    expect(
      (await readFile(path.join(destDir, 'spaces', spaceId, 'content', 'blog.jsonl'), 'utf8'))
        .trim()
        .split('\n'),
    ).toHaveLength(3)
    expect(
      JSON.parse(await readFile(path.join(destDir, 'spaces', spaceId, 'programs.json'), 'utf8')).programs,
    ).toHaveLength(1)
    expect(
      (await readFile(path.join(destDir, 'spaces', spaceId, 'chat.jsonl'), 'utf8')).trim().split('\n'),
    ).toHaveLength(5)
  })

  it('can be dry-run without writing the destination', async () => {
    const { report } = await migrate(['--dry-run'])
    expect(report.users.imported).toBe(2)
    await expect(readFile(path.join(destDir, 'users.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(path.join(destDir, 'spaces.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

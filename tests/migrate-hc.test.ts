import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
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

const DAY = 24 * 60 * 60 * 1000
/** A fixed "export time" so the DM window never depends on when the test runs. */
const T = Date.UTC(2026, 10, 1)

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
        role: 'owner',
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
        role: 'admin',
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
  await writeJson(path.join(hcDir, 'invite-codes.json'), {
    version: 1,
    codes: [
      // Already used by an account; must arrive spent.
      { code: 'BOUND001', createdAt: 1210, boundTo: 'zwh2', boundAt: 1220 },
      // Never used; must stay redeemable.
      { code: 'FREE0001', createdAt: 1230 },
    ],
  })
  await writeJson(path.join(hcDir, 'blog-social.json'), {
    comments: {
      'post-1': [
        { id: 'comment-1', author: 'zwh2', content: '写得好', ts: 1160 },
        // Soft-deleted by its own author: must arrive hidden, not resurrected.
        { id: 'comment-removed', author: '测试用户1', content: '删掉的评论', ts: 1170, removedAt: 1180 },
      ],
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
  await writeJson(path.join(hcDir, 'dm.json'), {
    conversations: [
      {
        id: 'dm-active',
        kind: 'direct',
        participants: ['zwh2', '测试用户1'],
        createdAt: T - 40 * DAY,
        updatedAt: T,
        readAt: { zwh2: T - 1 * DAY, 测试用户1: T - 2 * DAY },
        pinnedFor: ['zwh2'],
      },
      // The same pair again: HiComu merges both HC conversations into one thread.
      {
        id: 'dm-active-2',
        kind: 'direct',
        participants: ['zwh2', '测试用户1'],
        createdAt: T - 20 * DAY,
        updatedAt: T - 3 * DAY,
        readAt: { zwh2: T - 3 * DAY },
      },
      {
        id: 'dm-old',
        kind: 'direct',
        participants: ['zwh2', '测试用户1'],
        createdAt: T - 60 * DAY,
        updatedAt: T - 60 * DAY,
        readAt: {},
      },
      {
        id: 'dm-unmapped',
        kind: 'direct',
        participants: ['zwh2', '游客12345'],
        createdAt: T - 2 * DAY,
        updatedAt: T,
        readAt: {},
      },
      { id: 'dm-ai', kind: 'ai', owner: 'zwh2', name: '张宝', createdAt: T, updatedAt: T },
      { id: 'dm-local', kind: 'local', owner: 'zwh2', name: '老师', createdAt: T, updatedAt: T },
      { id: 'dm-notice', kind: 'notice', owner: 'zwh2', name: '公告', createdAt: T, updatedAt: T },
      { id: 'dm-letter', kind: 'letter', owner: 'zwh2', name: '匿名信', createdAt: T, updatedAt: T },
    ],
    messages: [
      { id: 'dm-1', conversationId: 'dm-active', from: 'zwh2', content: '很久以前', ts: T - 40 * DAY },
      {
        id: 'dm-2',
        conversationId: 'dm-active',
        from: '测试用户1',
        content: '在',
        ts: T - 2 * DAY,
        quote: { id: 'dm-1', from: '我', content: '很久以前' },
      },
      {
        id: 'dm-3',
        conversationId: 'dm-active',
        from: 'zwh2',
        content: '',
        ts: T - 2 * DAY + 1,
        imagesExpired: true,
      },
      {
        id: 'dm-4',
        conversationId: 'dm-active',
        from: 'zwh2',
        content: '带图',
        ts: T - 2 * DAY + 2,
        images: [`data:image/png;base64,${PNG.toString('base64')}`],
      },
      {
        id: 'dm-5',
        conversationId: 'dm-active',
        from: '测试用户1',
        content: '撤回',
        ts: T - 2 * DAY + 3,
        recalled: true,
      },
      {
        id: 'dm-6',
        conversationId: 'dm-active',
        from: 'zwh2',
        content: '转发内容',
        ts: T - 2 * DAY + 4,
        forward: { from: '测试用户1' },
      },
      {
        id: 'dm-7',
        conversationId: 'dm-active',
        from: 'zwh2',
        content: '',
        ts: T - 2 * DAY + 5,
        imagesExpired: true,
      },
      {
        id: 'dm-8',
        conversationId: 'dm-active',
        from: 'zwh2',
        content: '带了个小程序',
        ts: T - 2 * DAY + 6,
        ref: { kind: 'program', id: 'prog-1' },
      },
      { id: 'dm-9', conversationId: 'dm-active-2', from: 'zwh2', content: '另一个旧会话', ts: T - 3 * DAY },
      { id: 'dm-old-1', conversationId: 'dm-old', from: 'zwh2', content: '太老了', ts: T - 60 * DAY },
      { id: 'dm-u-1', conversationId: 'dm-unmapped', from: 'zwh2', content: '对不上', ts: T },
      { id: 'dm-ai-1', conversationId: 'dm-ai', from: 'zwh2', content: '张宝', ts: T },
      { id: 'dm-local-1', conversationId: 'dm-local', from: 'zwh2', content: '老师', ts: T },
      { id: 'dm-notice-1', conversationId: 'dm-notice', from: 'zwh2', content: '公告', ts: T },
      { id: 'dm-letter-1', conversationId: 'dm-letter', from: 'zwh2', content: '信', ts: T },
    ],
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
    expect(report.content.comments).toBe(2)
    expect(report.content.commentsHidden).toBe(1)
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
      siteRole: 'owner',
      avatarColor: '#ffb74d',
    })
    const renamed = users.find((user: { displayName: string }) => user.displayName === '鼠')
    expect(renamed.siteRole).toBe('admin')
    expect(renamed.username).toBe('hc_1')
    expect(renamed.loginAliases).toEqual(['测试用户1'])
    expect(users.find((user: { displayName: string }) => user.displayName === 'HC 迁移归档').username).toBe(
      'hc_archive',
    )
    expect(report.users.owner).toBe('zwh2')

    // HC's site-wide invite codes survive: the used one arrives spent, the free one works.
    expect(report.siteInvites).toMatchObject({
      source: 2,
      imported: 2,
      alreadyPresent: 0,
      available: 1,
    })
    const siteInvites = JSON.parse(await readFile(path.join(destDir, 'site-invites.json'), 'utf8')).invites
    const boundInvite = siteInvites.find((invite: { code: string }) => invite.code === 'BOUND001')
    expect(boundInvite).toMatchObject({ createdBy: 'hc-migration', maxUses: 1, uses: 1 })
    expect(boundInvite.expiresAt).toBeGreaterThan(Date.now())
    expect(
      siteInvites.find((invite: { code: string }) => invite.code === 'FREE0001'),
    ).toMatchObject({ maxUses: 1, uses: 0 })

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
    expect(blogEvents).toHaveLength(4)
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
      hiddenAt: null,
    })
    const removedComment = blogEvents.find((event) => event.item.id === 'comment-removed')!.item
    expect(removedComment).toMatchObject({
      parentId: 'post-1',
      authorUsername: 'hc_1',
      body: '删掉的评论',
      hiddenAt: 1180,
      hiddenBy: 'hc_1',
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

  it('repairs comments migrated before removedAt was mapped', async () => {
    await migrate()
    const spaces = JSON.parse(await readFile(path.join(destDir, 'spaces.json'), 'utf8')).spaces
    const log = path.join(destDir, 'spaces', spaces[0].id, 'content', 'blog.jsonl')
    const events = (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const record = events.find(
      (event: { type: string; item?: { id: string; hiddenAt: number | null; hiddenBy?: string } }) =>
        event.type === 'create' && event.item?.id === 'comment-removed',
    )
    record.item.hiddenAt = null
    delete record.item.hiddenBy
    await writeFile(log, events.map((event: unknown) => JSON.stringify(event)).join('\n') + '\n')

    const repaired = await migrate()
    expect(repaired.report.content.commentsHidden).toBe(1)
    const after = (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(after).toContainEqual(
      expect.objectContaining({ type: 'hide', id: 'comment-removed', at: 1180, by: 'hc_1' }),
    )

    // One-shot repair: the next run sees the hide event and appends nothing.
    const again = await migrate()
    expect(again.report.content.commentsHidden).toBe(0)
  })

  it('restores the site owner role on a re-run after an old migration lost it', async () => {
    await migrate()
    const usersPath = path.join(destDir, 'users.json')
    const users = JSON.parse(await readFile(usersPath, 'utf8')).users
    users.find((user: { username: string }) => user.username === 'zwh2').siteRole = 'admin'
    await writeFile(usersPath, JSON.stringify({ users }, null, 2))

    const again = await migrate()
    expect(again.report.users.rolesUpgraded).toBe(1)
    const after = JSON.parse(await readFile(usersPath, 'utf8')).users
    expect(
      after.find((user: { username: string }) => user.username === 'zwh2').siteRole,
    ).toBe('owner')
  })

  it('is idempotent across re-runs', async () => {
    await migrate()
    const { report } = await migrate()
    expect(report.users.imported).toBe(0)
    expect(report.content.blog).toBe(0)
    expect(report.content.qaQuestions).toBe(0)
    expect(report.programs.imported).toBe(0)
    expect(report.siteInvites).toMatchObject({ imported: 0, alreadyPresent: 2 })

    const users = JSON.parse(await readFile(path.join(destDir, 'users.json'), 'utf8')).users
    expect(users).toHaveLength(3)
    const spaces = JSON.parse(await readFile(path.join(destDir, 'spaces.json'), 'utf8')).spaces
    const spaceId = spaces[0].id
    expect(
      (await readFile(path.join(destDir, 'spaces', spaceId, 'content', 'blog.jsonl'), 'utf8'))
        .trim()
        .split('\n'),
    ).toHaveLength(4)
    expect(
      JSON.parse(await readFile(path.join(destDir, 'spaces', spaceId, 'programs.json'), 'utf8')).programs,
    ).toHaveLength(1)
    expect(
      (await readFile(path.join(destDir, 'spaces', spaceId, 'chat.jsonl'), 'utf8')).trim().split('\n'),
    ).toHaveLength(5)
  })

  it('keeps old Chinese logins and lets the later of two case-colliding accounts keep the plain name', async () => {
    await writeJson(path.join(hcDir, 'users.json'), {
      users: [
        // The same person registered 同学 earlier and 熊彦植 later. The later account
        // keeps the plain 熊彦植 name; the earlier account's display name yields.
        {
          username: '同学',
          displayName: '熊彦植',
          salt: '1'.repeat(32),
          hash: '2'.repeat(128),
          createdAt: 1000,
        },
        {
          username: '熊彦植',
          displayName: ',',
          salt: '3'.repeat(32),
          hash: '4'.repeat(128),
          createdAt: 2000,
        },
        // A Chinese HC号 that doubles as the display name: keep the alias anyway, so
        // editing the display name later does not silently remove the old login name.
        {
          username: '我爱学习',
          salt: '5'.repeat(32),
          hash: '6'.repeat(128),
          createdAt: 3000,
        },
        // HC allowed Ctcat/CtCat and ytl/Ytl to coexist (it compared exactly); HiComu
        // cannot. The later account keeps the plain name, the earlier one yields.
        {
          username: 'matsuko',
          displayName: 'Ctcat',
          salt: '7'.repeat(32),
          hash: '8'.repeat(128),
          createdAt: 4000,
        },
        {
          username: 'CtCat',
          salt: '9'.repeat(32),
          hash: 'a'.repeat(128),
          createdAt: 5000,
        },
        {
          username: 'ytl',
          salt: 'b'.repeat(32),
          hash: 'c'.repeat(128),
          createdAt: 6000,
        },
        {
          username: 'Ytl',
          salt: 'd'.repeat(32),
          hash: 'e'.repeat(128),
          createdAt: 7000,
        },
      ],
    })

    const { report } = await migrate()
    const users = JSON.parse(await readFile(path.join(destDir, 'users.json'), 'utf8')).users
    const mapped = (from: string) => {
      const item = report.users.mappings.find((entry: { from: string }) => entry.from === from)
      return users.find((user: { username: string }) => user.username === item.username)
    }

    const xiong = mapped('熊彦植')
    expect(xiong.displayName).toBe(',')
    expect(xiong.loginAliases).toEqual(['熊彦植'])
    expect(mapped('同学').displayName).toBe('熊彦植（HC）')
    expect(report.users.aliasBlocked.some((item: { from: string }) => item.from === '熊彦植')).toBe(false)

    const wo = mapped('我爱学习')
    expect(wo.displayName).toBe('我爱学习')
    expect(wo.loginAliases).toEqual(['我爱学习'])

    const ctcat = mapped('CtCat')
    expect(ctcat).toMatchObject({ username: 'ctcat', displayName: 'CtCat' })
    expect(ctcat.loginAliases).toBeUndefined()
    expect(mapped('matsuko').displayName).toBe('Ctcat（HC）')

    const ytlNew = mapped('Ytl')
    expect(ytlNew).toMatchObject({ username: 'ytl', displayName: 'Ytl' })
    expect(ytlNew.loginAliases).toBeUndefined()
    const ytlOld = mapped('ytl')
    expect(ytlOld).toMatchObject({ username: 'ytl_hc', displayName: 'ytl（HC）' })
    expect(report.users.aliasBlocked).toContainEqual({
      from: 'ytl',
      username: 'ytl_hc',
      displayName: 'ytl（HC）',
    })
    // Every earlier duplicate yielded its name, so nothing is left lurking behind a
    // later account's alias.
    expect(report.users.aliasShadows).toEqual([])

    // The login self-check proves nobody lost their way in: every source account is
    // reachable by its old username; only the known case-collision points at the later
    // account and is announced in the report.
    expect(report.users.loginAudit).toMatchObject({
      checked: 7,
      ownName: 6,
      unreachable: [],
      shadowed: [{ from: 'ytl', username: 'ytl_hc', resolvesTo: 'ytl' }],
    })
  })

  it('migrates recent real-user DMs only, merges old conversations, and is idempotent', async () => {
    const threadId = createHash('sha256').update('hc_1|zwh2').digest('hex').slice(0, 32)
    const { report } = await migrate(['--dm-days', '30'])

    expect(report.dm).toMatchObject({
      enabled: true,
      sourceThreads: 4,
      ignoredNonDirect: 4,
      sourceMessages: 11,
      messagesInWindow: 9,
      activeThreads: 3,
      outsideWindow: 1,
      skippedUnmapped: 1,
      skippedRecalled: 1,
      mediaCopied: 1,
      mediaExpired: 2,
      quotes: 1,
      forwards: 1,
      refsDropped: 1,
      migratedThreads: 1,
      mergedConversations: 2,
      messagesMigrated: 8,
      messagesAlreadyPresent: 0,
    })

    const index = JSON.parse(await readFile(path.join(destDir, 'dm-index.json'), 'utf8'))
    expect(index.threads).toHaveLength(1)
    expect(index.threads[0]).toMatchObject({
      id: threadId,
      a: 'hc_1',
      b: 'zwh2',
      createdAt: T - 40 * DAY,
      lastMessageAt: T - 2 * DAY + 6,
      lastBody: '带了个小程序',
      lastFrom: 'zwh2',
      readAt: { zwh2: T - 1 * DAY, hc_1: T - 2 * DAY },
    })

    const messages = (await readFile(path.join(destDir, 'dm', `${threadId}.jsonl`), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(messages.map((message) => message.id)).toEqual([
      'dm-1',
      'dm-9',
      'dm-2',
      'dm-3',
      'dm-4',
      'dm-6',
      'dm-7',
      'dm-8',
    ])
    // Full history of a window-active thread: the old first message is kept.
    expect(messages[0]).toMatchObject({ from: 'zwh2', body: '很久以前' })
    expect(messages[2].quote).toEqual({ id: 'dm-1', author: '鼠', excerpt: '很久以前' })
    expect(messages[3].body).toBe('[图片已过期]')
    expect(messages[4].media[0]).toMatch(new RegExp(`^/api/dm-media/${threadId}/[a-f0-9-]+\\.png$`))
    expect(messages[5].body).toBe('【转发自 鼠】\n转发内容')
    const mediaFile = path.join(
      destDir,
      'dm-media',
      threadId,
      path.basename(messages[4].media[0]),
    )
    expect(await readFile(mediaFile)).toEqual(PNG)

    const relations = JSON.parse(await readFile(path.join(destDir, 'dm-relations.json'), 'utf8'))
    const spaces = JSON.parse(await readFile(path.join(destDir, 'spaces.json'), 'utf8'))
    expect(relations.relations).toEqual([
      { pair: 'hc_1|zwh2', originSpaceId: spaces.spaces[0].id, createdAt: T - 40 * DAY },
    ])

    const prefs = JSON.parse(await readFile(path.join(destDir, 'chat-prefs.json'), 'utf8'))
    expect(prefs.prefs.zwh2.pinned).toContain(`dm:${threadId}`)

    // Re-running must add nothing: same threads, same messages, same pins.
    const again = await migrate(['--dm-days', '30'])
    expect(again.report.dm).toMatchObject({
      migratedThreads: 1,
      mergedConversations: 2,
      messagesMigrated: 0,
      messagesAlreadyPresent: 8,
      mediaCopied: 0,
    })
    const indexAgain = JSON.parse(await readFile(path.join(destDir, 'dm-index.json'), 'utf8'))
    expect(indexAgain.threads).toHaveLength(1)
    const prefsAgain = JSON.parse(await readFile(path.join(destDir, 'chat-prefs.json'), 'utf8'))
    expect(
      prefsAgain.prefs.zwh2.pinned.filter((id: string) => id === `dm:${threadId}`),
    ).toHaveLength(1)
  })

  it('migrates the full DM history by default, with no window', async () => {
    const threadId = createHash('sha256').update('hc_1|zwh2').digest('hex').slice(0, 32)
    const { report } = await migrate()

    expect(report.dm.window).toMatchObject({ mode: 'all', cutoff: null })
    expect(report.dm).toMatchObject({
      sourceThreads: 4,
      activeThreads: 4,
      outsideWindow: 0,
      emptyThreads: 0,
      skippedUnmapped: 1,
      mergedConversations: 3,
      migratedThreads: 1,
      messagesMigrated: 9,
      skippedRecalled: 1,
    })

    const messages = (await readFile(path.join(destDir, 'dm', `${threadId}.jsonl`), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    // The 60-day-old message is part of the same pair's history and must be kept.
    expect(messages.map((message) => message.id)[0]).toBe('dm-old-1')
    expect(messages).toHaveLength(9)

    const index = JSON.parse(await readFile(path.join(destDir, 'dm-index.json'), 'utf8'))
    expect(index.threads[0]).toMatchObject({
      id: threadId,
      createdAt: T - 60 * DAY,
      lastMessageAt: T - 2 * DAY + 6,
    })
  })

  it('can drop out-of-window messages in an active DM thread', async () => {
    const { report } = await migrate(['--dm-days', '30', '--dm-messages-only'])
    expect(report.dm.messagesMigrated).toBe(7)
    const threadId = createHash('sha256').update('hc_1|zwh2').digest('hex').slice(0, 32)
    const ids = (await readFile(path.join(destDir, 'dm', `${threadId}.jsonl`), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).id)
    expect(ids).not.toContain('dm-1')
  })

  it('can skip DM migration entirely', async () => {
    const { report } = await migrate(['--dm-skip'])
    expect(report.dm.enabled).toBe(false)
    await expect(readFile(path.join(destDir, 'dm-index.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('can be dry-run without writing the destination', async () => {
    const { report } = await migrate(['--dry-run'])
    expect(report.users.imported).toBe(2)
    await expect(readFile(path.join(destDir, 'users.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(path.join(destDir, 'spaces.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

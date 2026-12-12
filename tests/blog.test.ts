import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { addMember, createCommunity, getMembership } from '../lib/communities'
import { installPlugin, loadCommunityManifest } from '../lib/plugins/host'
import { getPlugin } from '../lib/plugins/registry'
import {
  blogCommentCounts,
  createBlogComment,
  createBlogPost,
  listBlogComments,
  listBlogPosts,
  blogExcerpt,
  getBlogPost,
  updateBlogPost,
} from '../lib/blog'
import { hideContent } from '../lib/content'
import { likeInfo, setLiked } from '../lib/blog-social'
import { markdownOutline, renderMarkdown } from '../lib/markdown'
import { canViewContent } from '../lib/visibility'
import type { Space, User } from '../lib/types'

let dir: string
let alice: User
let bob: User

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-blog-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  alice = (await findUser('alice'))!
  bob = (await findUser('bob'))!
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

async function spaceWithBlog(): Promise<Space> {
  const community = await createCommunity({ owner: 'alice', name: 'Blog', slug: 'blog-test' })
  await installPlugin(community.id, 'blog')
  return community
}

describe('markdown', () => {
  it('escapes raw HTML instead of executing it', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;script&gt;')
  })

  it('renders headings, bold, code, and lists', () => {
    const html = renderMarkdown('# 标题\n\n**粗体** 和 `code`\n\n- 一\n- 二')
    expect(html).toContain('<h1 id="h-标题-0">标题</h1>')
    expect(html).toContain('<strong>粗体</strong>')
    expect(html).toContain('<code>code</code>')
    expect(html).toContain('<ul><li>一</li><li>二</li></ul>')
  })

  it('assigns heading ids that match the reading outline', () => {
    const source = '# 一\n\n## 二 **粗**\n\n### 三'
    const outline = markdownOutline(source)
    expect(outline).toHaveLength(3)
    expect(outline.map((item) => [item.level, item.text, item.id])).toEqual([
      [1, '一', 'h-一-0'],
      [2, '二 粗', 'h-二-粗-1'],
      [3, '三', 'h-三-2'],
    ])
    const html = renderMarkdown(source)
    for (const item of outline) expect(html).toContain(`id="${item.id}"`)
    // Ids stay unique even when two headings have the same text.
    const duplicate = markdownOutline('## 相同\n\n## 相同')
    expect(duplicate[0].id).not.toBe(duplicate[1].id)
  })

  it('drops javascript: links but keeps https links', () => {
    expect(renderMarkdown('[点我](javascript:alert(1))')).not.toContain('href')
    expect(renderMarkdown('[点我](https://example.com)')).toContain('href="https://example.com"')
  })

  it('escapes code block contents', () => {
    const html = renderMarkdown('```\n<script>x</script>\n```')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
  })

  it('preserves leading spaces in markdown paragraphs', () => {
    const html = renderMarkdown('  第一段缩进\n  第二行缩进\n\n　　全角缩进')
    expect(html).toContain('<p>  第一段缩进<br>  第二行缩进</p>')
    expect(html).toContain('<p>　　全角缩进</p>')
  })
})

describe('blog plugin', () => {
  it('preserves leading spaces on the first line when creating and updating a blog post', async () => {
    const community = await spaceWithBlog()
    const created = await createBlogPost({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      title: '缩进测试',
      body: '\n  首行缩进\n    次行缩进\n',
      media: [],
      visibility: 'members',
    })
    expect(created.body).toBe('  首行缩进\n    次行缩进')

    const updated = await updateBlogPost({
      community,
      item: created,
      actor: alice,
      title: '缩进测试',
      body: '　　全角缩进\n  半角缩进',
    })
    expect(updated.body).toBe('　　全角缩进\n  半角缩进')
  })

  it('likes and comments through the kernel', async () => {
    const community = await spaceWithBlog()
    await addMember(community.id, 'bob')
    const post = await createBlogPost({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      title: '互动',
      body: '正文',
      media: [],
      visibility: 'members',
    })
    expect((await likeInfo(community.id, [post.id], 'alice')).get(post.id)).toEqual({ count: 0, liked: false })
    expect(await setLiked({ spaceId: community.id, postId: post.id, username: 'alice', liked: true })).toEqual({
      count: 1,
      liked: true,
    })
    await setLiked({ spaceId: community.id, postId: post.id, username: 'bob', liked: true })
    expect((await likeInfo(community.id, [post.id], 'bob')).get(post.id)).toEqual({ count: 2, liked: true })
    await setLiked({ spaceId: community.id, postId: post.id, username: 'bob', liked: false })
    expect((await likeInfo(community.id, [post.id], 'alice')).get(post.id)?.count).toBe(1)

    const comment = await createBlogComment({
      community,
      plugin: getPlugin('blog'),
      author: bob,
      post,
      viewer: bob,
      membership: await getMembership(community.id, 'bob'),
      body: '第一条评论',
    })
    expect(comment.parentId).toBe(post.id)
    expect(comment.visibility).toBe('members')
    expect(await listBlogComments({ community, viewer: alice, membership: null, postId: post.id })).toHaveLength(1)
    // The comment must not leak into the top-level blog list.
    expect(await listBlogPosts({ community, viewer: alice })).toHaveLength(1)
  })

  it('never lists a hidden comment, even for a moderator, and keeps counts in sync', async () => {
    const community = await spaceWithBlog()
    const membership = await getMembership(community.id, 'alice')
    const post = await createBlogPost({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      title: '有评论的帖子',
      body: '正文',
      media: [],
      visibility: 'members',
    })
    const comment = await createBlogComment({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      post,
      viewer: alice,
      membership,
      body: '待删评论',
    })
    const mine = { community, viewer: alice, membership, postId: post.id }
    expect(await listBlogComments(mine)).toHaveLength(1)

    await hideContent({ community, item: comment, actor: alice, membership })
    // Removed comments disappear for everyone; the owner must not see them greyed.
    expect(await listBlogComments(mine)).toHaveLength(0)
    expect((await blogCommentCounts(community.id)).get(post.id) ?? 0).toBe(0)
  })

  it('stores, filters, searches, and edits blog categories', async () => {
    const community = await spaceWithBlog()
    const fiction = await createBlogPost({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      title: '小说',
      body: '第一章 很久以前',
      media: [],
      visibility: 'members',
      category: 'fiction',
    })
    await createBlogPost({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      title: '游戏',
      body: '今天打游戏',
      media: [],
      visibility: 'members',
      category: 'game',
    })
    const base = { community, viewer: alice }
    expect((await listBlogPosts({ ...base, categories: ['fiction'] })).map((post) => post.id)).toEqual([fiction.id])
    expect((await listBlogPosts({ ...base, query: '游戏' })).map((post) => post.title)).toEqual(['游戏'])

    const updated = await updateBlogPost({
      community,
      item: fiction,
      actor: alice,
      title: fiction.title ?? '',
      body: fiction.body,
      category: 'story',
    })
    expect(updated.category).toBe('story')
    expect((await listBlogPosts({ ...base, categories: ['fiction'] }))).toHaveLength(0)
    expect((await listBlogPosts({ ...base, categories: ['story'] }))).toHaveLength(1)
  })

  it('orders by the last edit and paginates by that time', async () => {
    const community = await spaceWithBlog()
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
      const first = await createBlogPost({
        community,
        plugin: getPlugin('blog'),
        author: alice,
        title: '先写的',
        body: '正文',
        media: [],
        visibility: 'members',
        category: 'fiction',
      })
      vi.setSystemTime(new Date('2026-12-01T10:05:00Z'))
      const second = await createBlogPost({
        community,
        plugin: getPlugin('blog'),
        author: alice,
        title: '后写的',
        body: '正文',
        media: [],
        visibility: 'members',
        category: 'fiction',
      })
      expect((await listBlogPosts({ community, viewer: alice })).map((post) => post.id)).toEqual([
        second.id,
        first.id,
      ])

      vi.setSystemTime(new Date('2026-12-01T10:10:00Z'))
      const edited = await updateBlogPost({
        community,
        item: first,
        actor: alice,
        title: first.title ?? '',
        body: '改过了',
        category: 'fiction',
      })
      expect(edited.editedAt).toBe(Date.parse('2026-12-01T10:10:00Z'))

      // HC's rule: an edited post jumps back above a newer one.
      expect((await listBlogPosts({ community, viewer: alice })).map((post) => post.id)).toEqual([
        first.id,
        second.id,
      ])

      // "更早的文章" continues after the last row's update time, not its creation time.
      const page = await listBlogPosts({ community, viewer: alice, limit: 1 })
      expect(page.map((post) => post.id)).toEqual([first.id])
      const cursor = Math.max(page[0].createdAt, page[0].editedAt ?? 0)
      expect(
        (await listBlogPosts({ community, viewer: alice, limit: 1, before: cursor })).map(
          (post) => post.id,
        ),
      ).toEqual([second.id])
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets the author change a post between author-only and members after publishing', async () => {
    const community = await spaceWithBlog()
    const post = await createBlogPost({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      title: '日记',
      body: '正文',
      media: [],
      visibility: 'author',
    })
    expect(await listBlogPosts({ community, viewer: bob })).toHaveLength(0)

    const widened = await updateBlogPost({
      community,
      item: post,
      actor: alice,
      title: post.title ?? '',
      body: post.body,
      visibility: 'members',
      plugin: getPlugin('blog'),
    })
    expect(widened.visibility).toBe('members')
    expect((await getBlogPost(community.id, post.id))?.visibility).toBe('members')
    expect((await listBlogPosts({ community, viewer: bob })).map((item) => item.id)).toContain(post.id)

    const narrowed = await updateBlogPost({
      community,
      item: widened,
      actor: alice,
      title: widened.title ?? '',
      body: widened.body,
      visibility: 'author',
      plugin: getPlugin('blog'),
    })
    expect(narrowed.visibility).toBe('author')
    expect(await listBlogPosts({ community, viewer: bob })).toHaveLength(0)
  })

  it('shows an author-only post to its author and nobody else', async () => {
    const community = await spaceWithBlog()
    await addMember(community.id, 'bob')
    const post = await createBlogPost({
      community,
      plugin: getPlugin('blog'),
      author: alice,
      title: '日记',
      body: '只有我能看',
      media: [],
      visibility: 'author',
    })
    expect(canViewContent(post, alice)).toBe(true)
    expect(canViewContent(post, bob)).toBe(false)
    expect(await listBlogPosts({ community, viewer: alice })).toHaveLength(1)
    expect(await listBlogPosts({ community, viewer: bob })).toHaveLength(0)
    // "我的文章" uses the author filter but still enforces author-only visibility.
    expect(await listBlogPosts({ community, viewer: alice, author: 'alice' })).toHaveLength(1)
    expect(await listBlogPosts({ community, viewer: bob, author: 'bob' })).toHaveLength(0)
    // Moderators do not get an exception: author-only means author-only.
    expect(await listBlogPosts({ community, viewer: bob, membership: { spaceId: community.id, username: 'bob', role: 'admin', joinedAt: 1 } })).toHaveLength(0)
  })

  it('creates a post with a title and lists only top-level blog items', async () => {
    const community = await spaceWithBlog()
    const plugin = getPlugin('blog')
    const post = await createBlogPost({
      community,
      plugin,
      author: alice,
      title: '第一篇文章',
      body: '# 你好\n\n正文',
      media: [],
      visibility: 'members',
    })
    const views = await listBlogPosts({ community, viewer: alice, membership: await getMembership(community.id, 'alice') })
    expect(views).toHaveLength(1)
    expect(views[0].title).toBe('第一篇文章')
    expect(views[0].format).toBe('markdown')
    expect(views[0].mine).toBe(true)
    expect(post.title).toBe('第一篇文章')
  })

  it('rejects an empty title and lets only the author edit', async () => {
    const community = await spaceWithBlog()
    const plugin = getPlugin('blog')
    await expect(
      createBlogPost({ community, plugin, author: alice, title: '   ', body: 'x', media: [], visibility: 'members' }),
    ).rejects.toThrow('empty_title')
    const post = await createBlogPost({
      community,
      plugin,
      author: alice,
      title: '原标题',
      body: '正文',
      media: [],
      visibility: 'members',
    })
    await expect(
      updateBlogPost({ community, item: post, actor: bob, title: '偷改', body: 'x' }),
    ).rejects.toThrow('forbidden')
    const edited = await updateBlogPost({ community, item: post, actor: alice, title: '新标题', body: '新正文' })
    expect(edited.title).toBe('新标题')
    expect((await getBlogPost(community.id, post.id))?.title).toBe('新标题')
  })

  it('makes the excerpt a plain-text teaser', () => {
    expect(blogExcerpt('# 标题\n\n**粗体** [链接](https://x.test)')).toBe('标题 粗体 链接')
  })

  it('installs into the manifest without becoming a join plugin', async () => {
    const community = await spaceWithBlog()
    const manifest = await loadCommunityManifest(community.id)
    expect(manifest.plugins.find((item) => item.id === 'blog')?.enabled).toBe(true)
    expect(manifest.joinPluginId).toBe('invite-code')
    expect(manifest.layout).toContain('blog')
  })
})

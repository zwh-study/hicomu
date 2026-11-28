import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { createCommunity, getMembership } from '../lib/communities'
import { installPlugin, loadCommunityManifest } from '../lib/plugins/host'
import { getPlugin } from '../lib/plugins/registry'
import { createBlogPost, listBlogPosts, blogExcerpt, getBlogPost, updateBlogPost } from '../lib/blog'
import { renderMarkdown } from '../lib/markdown'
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
    expect(html).toContain('<h1>标题</h1>')
    expect(html).toContain('<strong>粗体</strong>')
    expect(html).toContain('<code>code</code>')
    expect(html).toContain('<ul><li>一</li><li>二</li></ul>')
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
})

describe('blog plugin', () => {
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

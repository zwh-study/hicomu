import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { createCommunity, getMembership, updateSpace } from '../lib/communities'
import { createContent, hideContent } from '../lib/content'
import { listPublicExplore } from '../lib/explore'
import { createBlogPost } from '../lib/blog'
import { createQaAnswer, createQaQuestion, listPublicQaAnswers, publicQaReadable } from '../lib/qa'
import { installPlugin } from '../lib/plugins/host'
import { officialPlugins } from '../lib/plugins/registry'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-explore-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

async function post(
  community: Awaited<ReturnType<typeof createCommunity>>,
  body: string,
  options: { visibility?: 'members' | 'public'; anonymous?: boolean } = {},
) {
  const author = (await findUser('alice'))!
  return createContent({
    community,
    plugin: officialPlugins.feed,
    author,
    body,
    media: [],
    anonymous: options.anonymous ?? false,
    visibility: options.visibility ?? 'members',
  })
}

describe('explore', () => {
  it('lists only public, visible, non-anonymous content from public communities', async () => {
    const pub = await createCommunity({ owner: 'alice', name: 'Public', slug: 'public-space', visibility: 'public' })
    const priv = await createCommunity({ owner: 'alice', name: 'Private', slug: 'private-space' })
    const publicPost = await post(pub, 'everyone can see this', { visibility: 'public' })
    await post(pub, 'members only')
    await post(pub, 'secret', { anonymous: true, visibility: 'public' })
    await post(priv, 'private public?', { visibility: 'public' })

    const items = await listPublicExplore()
    expect(items.map((item) => item.body)).toEqual(['everyone can see this'])
    expect(items[0]).toMatchObject({
      spaceSlug: 'public-space',
      spaceName: 'Public',
      authorName: 'Alice',
      pluginId: 'feed',
    })
    expect(items[0].id).toBe(publicPost.id)
  })

  it('drops content once it is hidden or the community stops being public', async () => {
    const pub = await createCommunity({ owner: 'alice', name: 'Public', slug: 'public-space', visibility: 'public' })
    const item = await post(pub, 'visible for now', { visibility: 'public' })
    expect((await listPublicExplore()).map((entry) => entry.id)).toContain(item.id)

    const author = (await findUser('alice'))!
    await hideContent({
      community: pub,
      item,
      actor: author,
      membership: await getMembership(pub.id, 'alice'),
    })
    expect((await listPublicExplore()).map((entry) => entry.id)).not.toContain(item.id)

    await updateSpace(pub.id, (space) => {
      space.visibility = 'private'
    })
    const second = await post(pub, 'posted after switch', { visibility: 'public' })
    expect((await listPublicExplore()).map((entry) => entry.id)).not.toContain(second.id)
  })

  it('turns a public blog into a cover and a Markdown-free teaser', async () => {
    const pub = await createCommunity({ owner: 'alice', name: 'Blog space', slug: 'blog-space', visibility: 'public' })
    await installPlugin(pub.id, 'blog')
    const image = `/api/media/${pub.id}/11111111-2222-4333-8444-555555555555.png`
    const author = (await findUser('alice'))!
    const blog = await createBlogPost({
      community: pub,
      plugin: officialPlugins.blog,
      author,
      title: '图说',
      body: `第一段正文。\n\n![](${image})`,
      media: [],
      visibility: 'public',
    })

    const item = (await listPublicExplore()).find((entry) => entry.id === blog.id)!
    expect(item.href).toBe(`/explore/blog/blog-space/${blog.id}`)
    expect(item.communityHref).toBe(`/c/blog-space/blog/${blog.id}`)
    expect(item.excerpt).toContain('第一段正文')
    expect(item.excerpt).not.toContain('![')
    expect(item.cover).toBe(image)
  })

  it('routes public Q&A to explore & community detail pages and filters by pluginIds', async () => {
    const pub = await createCommunity({ owner: 'alice', name: 'QA space', slug: 'qa-space', visibility: 'public' })
    await installPlugin(pub.id, 'qa')
    await installPlugin(pub.id, 'blog')
    const author = (await findUser('alice'))!

    const q = await createQaQuestion({
      community: pub,
      plugin: officialPlugins.qa,
      author,
      title: '探索里怎么直接点进问答？',
      body: '希望点击问题能直接打开详情页。',
      anonymous: false,
      visibility: 'public',
    })
    await createQaAnswer({
      community: pub,
      plugin: officialPlugins.qa,
      author,
      questionId: q.id,
      body: '现在支持双入口直接访问了。',
      anonymous: false,
    })
    await createBlogPost({
      community: pub,
      plugin: officialPlugins.blog,
      author,
      title: '另一篇博客',
      body: '正文',
      media: [],
      visibility: 'public',
    })

    const qaOnly = await listPublicExplore({ pluginIds: ['qa'] })
    expect(qaOnly).toHaveLength(1)
    expect(qaOnly[0].href).toBe(`/explore/qa/qa-space/${q.id}`)
    expect(qaOnly[0].communityHref).toBe(`/c/qa-space/qa/${q.id}`)
    expect(qaOnly[0].answerCount).toBe(1)

    expect(publicQaReadable(pub, null, q)).toBe(true)
    const answers = await listPublicQaAnswers(pub, q.id)
    expect(answers).toHaveLength(1)
    expect(answers[0].body).toBe('现在支持双入口直接访问了。')
  })
})

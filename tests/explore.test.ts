import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { createCommunity, getMembership, updateSpace } from '../lib/communities'
import { createContent, hideContent } from '../lib/content'
import { listPublicExplore } from '../lib/explore'
import { createBlogPost } from '../lib/blog'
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
    expect(item.href).toBe(`/c/blog-space/blog/${blog.id}`)
    expect(item.excerpt).toContain('第一段正文')
    expect(item.excerpt).not.toContain('![')
    expect(item.cover).toBe(image)
  })
})

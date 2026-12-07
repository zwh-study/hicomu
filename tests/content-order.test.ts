import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { createCommunity, getMembership } from '../lib/communities'
import { installPlugin } from '../lib/plugins/host'
import { officialPlugins } from '../lib/plugins/registry'
import { createBlogPost, listBlogPosts } from '../lib/blog'
import { createQaQuestion, listQaQuestions } from '../lib/qa'
import { applyManualOrder, getSpaceContentOrder, parseOrderIds, saveSpaceContentOrder } from '../lib/content-order'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-order-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('content-order', () => {
  it('places manually ordered ids first and keeps remaining items in relative order', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
    expect(applyManualOrder(items, ['c', 'a']).map((i) => i.id)).toEqual(['c', 'a', 'b', 'd'])
    expect(applyManualOrder(items, []).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('deduplicates and validates order ids', () => {
    expect(parseOrderIds(['a', 'b', 'a'])).toEqual(['a', 'b'])
    expect(() => parseOrderIds('not-array')).toThrow('invalid_order')
    expect(() => parseOrderIds([''])).toThrow('invalid_order')
  })

  it('persists manual order for blog and qa and applies it on read', async () => {
    const pub = await createCommunity({ owner: 'alice', name: 'Order Space', slug: 'order-space', visibility: 'public' })
    await installPlugin(pub.id, 'blog')
    await installPlugin(pub.id, 'qa')
    const author = (await findUser('alice'))!
    const membership = await getMembership(pub.id, 'alice')

    const b1 = await createBlogPost({
      community: pub,
      plugin: officialPlugins.blog,
      author,
      title: 'First',
      body: '1',
      media: [],
      visibility: 'public',
    })
    const b2 = await createBlogPost({
      community: pub,
      plugin: officialPlugins.blog,
      author,
      title: 'Second',
      body: '2',
      media: [],
      visibility: 'public',
    })
    const q1 = await createQaQuestion({
      community: pub,
      plugin: officialPlugins.qa,
      author,
      title: 'Q1',
      body: '1',
      anonymous: false,
      visibility: 'public',
    })
    const q2 = await createQaQuestion({
      community: pub,
      plugin: officialPlugins.qa,
      author,
      title: 'Q2',
      body: '2',
      anonymous: false,
      visibility: 'public',
    })

    await saveSpaceContentOrder(pub.id, 'blog', [b1.id, b2.id], 'alice')
    await saveSpaceContentOrder(pub.id, 'qa', [q1.id, q2.id], 'alice')

    expect(await getSpaceContentOrder(pub.id, 'blog')).toEqual([b1.id, b2.id])
    const blogs = await listBlogPosts({ community: pub, viewer: author, membership })
    expect(blogs.map((b) => b.id)).toEqual([b1.id, b2.id])

    const qas = await listQaQuestions({ community: pub, viewer: author, membership })
    expect(qas.map((q) => q.id)).toEqual([q1.id, q2.id])

    // Reset clears manual order
    await saveSpaceContentOrder(pub.id, 'blog', [], 'alice')
    expect(await getSpaceContentOrder(pub.id, 'blog')).toEqual([])
  })
})

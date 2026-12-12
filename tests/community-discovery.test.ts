import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { addMember, createCommunity, updateSpace } from '../lib/communities'
import { installPlugin } from '../lib/plugins/host'
import { officialPlugins } from '../lib/plugins/registry'
import { createBlogPost } from '../lib/blog'
import { listDiscoverableCommunities, listDiscoveryAdminRows } from '../lib/community-discovery'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-discovery-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#10b981' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('community-discovery', () => {
  it('lists only public, discoverable, unblocked communities and orders featured first', async () => {
    const pub1 = await createCommunity({
      owner: 'alice',
      name: 'Alpha',
      slug: 'alpha',
      visibility: 'public',
      discoverable: true,
    })
    const pub2 = await createCommunity({
      owner: 'bob',
      name: 'Beta',
      slug: 'beta',
      visibility: 'public',
      discoverable: true,
    })
    await addMember(pub1.id, 'bob')

    // Opted out public community
    await createCommunity({
      owner: 'alice',
      name: 'Quiet Public',
      slug: 'quiet',
      visibility: 'public',
      discoverable: false,
    })
    // Private community
    await createCommunity({
      owner: 'alice',
      name: 'Secret',
      slug: 'secret',
      visibility: 'private',
    })

    await installPlugin(pub1.id, 'blog')
    const alice = (await findUser('alice'))!
    await createBlogPost({
      community: pub1,
      plugin: officialPlugins.blog,
      author: alice,
      title: 'Hello',
      body: 'World',
      media: [],
      visibility: 'public',
    })

    // Alpha has 2 members vs Beta 1 member -> Alpha first
    let list = await listDiscoverableCommunities()
    expect(list.map((c) => c.slug)).toEqual(['alpha', 'beta'])
    expect(list[0]).toMatchObject({ memberCount: 2, publicBlogCount: 1, featured: false })

    // Feature Beta -> Beta moves to first
    await updateSpace(pub2.id, (s) => {
      s.featuredAt = Date.now()
    })
    list = await listDiscoverableCommunities()
    expect(list.map((c) => c.slug)).toEqual(['beta', 'alpha'])
    expect(list[0].featured).toBe(true)

    // Block Alpha -> Alpha disappears from discovery, but remains in admin rows
    await updateSpace(pub1.id, (s) => {
      s.discoveryBlockedAt = Date.now()
    })
    list = await listDiscoverableCommunities()
    expect(list.map((c) => c.slug)).toEqual(['beta'])

    const adminRows = await listDiscoveryAdminRows()
    expect(adminRows.map((r) => r.slug)).toContain('alpha')
    expect(adminRows.map((r) => r.slug)).toContain('quiet')
    expect(adminRows.map((r) => r.slug)).not.toContain('secret')
  })
})

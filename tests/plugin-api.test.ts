import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { addMember, createCommunity, getMembership } from '../lib/communities'
import {
  reviewCommunityPlugin,
  submitCommunityPlugin,
} from '../lib/community-plugins'
import { getInstalledPlugin, installPlugin } from '../lib/plugins/host'
import { PluginCallError, runPluginCall } from '../lib/plugin-api'
import type { Membership, PluginInstall, PluginManifest, Space, User } from '../lib/types'

const CODE = '<!doctype html><html><body>plugin</body></html>'

let dir: string
let slugSeq = 0

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-plugin-api-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

interface Setup {
  community: Space
  install: PluginInstall
  plugin: PluginManifest
  viewer: User
  membership: Membership
  pluginId: string
}

async function makeSetup(permissions: string[]): Promise<Setup> {
  slugSeq += 1
  const community = await createCommunity({
    owner: 'alice',
    name: '插件 API',
    slug: `plugin-api-${slugSeq}`,
  })
  await addMember(community.id, 'bob')
  const submitted = await submitCommunityPlugin({
    actor: 'alice',
    communityId: community.id,
    name: '留言板',
    description: '测试插件',
    version: '1.0.0',
    icon: 'chat',
    permissions,
    code: CODE,
  })
  await reviewCommunityPlugin({
    pluginId: submitted.pluginId,
    action: 'approve',
    version: '1.0.0',
    actor: 'alice',
  })
  await installPlugin(community.id, submitted.pluginId)
  const found = await getInstalledPlugin(community.id, submitted.pluginId)
  const viewer = await findUser('alice')
  const membership = await getMembership(community.id, 'alice')
  if (!found || !viewer || !membership) throw new Error('setup failed')
  return {
    community,
    install: found.install,
    plugin: found.plugin,
    viewer,
    membership,
    pluginId: submitted.pluginId,
  }
}

function call(setup: Setup, method: string, params: Record<string, unknown> = {}) {
  return runPluginCall({
    space: setup.community,
    viewer: setup.viewer,
    membership: setup.membership,
    manifest: setup.plugin,
    install: setup.install,
    method,
    params,
  })
}

describe('community plugin host API', () => {
  it('returns the space, viewer and member directory within declared permissions', async () => {
    const setup = await makeSetup(['members.read'])
    expect(await call(setup, 'space.get')).toMatchObject({
      slug: setup.community.slug,
      name: '插件 API',
      kind: 'community',
    })
    expect(await call(setup, 'me.get')).toMatchObject({
      username: 'alice',
      role: 'owner',
    })
    const members = (await call(setup, 'members.list')) as {
      members: { username: string; displayName: string; role: string }[]
    }
    expect(members.members.map((member) => member.username).sort()).toEqual(['alice', 'bob'])
    expect(members.members.find((member) => member.username === 'bob')?.displayName).toBe('Bob')

    await expect(call(setup, 'space.get')).resolves.toBeTruthy()
  })

  it('denies members.list without members.read', async () => {
    const setup = await makeSetup([])
    await expect(call(setup, 'members.list')).rejects.toMatchObject({
      message: expect.stringContaining('members.read'),
      status: 403,
    })
  })

  it('round-trips the plugin KV store and reports usage', async () => {
    const setup = await makeSetup([])
    await call(setup, 'store.set', { key: 'theme', value: 'dark' })
    expect(await call(setup, 'store.get', { key: 'theme' })).toBe('dark')
    expect(await call(setup, 'store.get', { key: 'missing' })).toBeNull()
    const usage = (await call(setup, 'store.usage')) as { used: number; keys: number }
    expect(usage.keys).toBe(1)
    expect(usage.used).toBeGreaterThan(0)

    await call(setup, 'store.remove', { key: 'theme' })
    expect(await call(setup, 'store.get', { key: 'theme' })).toBeNull()
    await call(setup, 'store.set', { key: 'a', value: 'b' })
    await call(setup, 'store.clear')
    expect(((await call(setup, 'store.usage')) as { keys: number }).keys).toBe(0)
  })

  it('rejects a value over the per-key ceiling and a missing key', async () => {
    const setup = await makeSetup([])
    await expect(
      call(setup, 'store.set', { key: 'big', value: 'x'.repeat(256 * 1024 + 1) }),
    ).rejects.toMatchObject({ status: 413 })
    await expect(call(setup, 'store.get', {})).rejects.toMatchObject({ status: 400 })
  })

  it('creates, lists and hides content through the kernel with content permissions', async () => {
    const setup = await makeSetup(['content.read', 'content.write'])
    const created = (await call(setup, 'content.create', {
      title: '第一条',
      body: '大家好',
    })) as { id: string; body: string; authorName: string }
    expect(created.body).toBe('大家好')
    expect(created.authorName).toBe('Alice')

    const listed = (await call(setup, 'content.list', { limit: 10 })) as {
      items: { id: string; title: string }[]
    }
    expect(listed.items).toHaveLength(1)
    expect(listed.items[0].title).toBe('第一条')

    await call(setup, 'content.delete', { id: created.id })
    const after = (await call(setup, 'content.list')) as { items: unknown[] }
    expect(after.items).toEqual([])

    const usage = (await call(setup, 'space.get')) as { theme: { primary: string } }
    expect(usage.theme.primary).toBeTruthy()
  })

  it('requires content.write and refuses anonymous content', async () => {
    const setup = await makeSetup(['content.read'])
    await expect(call(setup, 'content.create', { body: 'x' })).rejects.toMatchObject({ status: 403 })

    const writer = await makeSetup(['content.write'])
    await expect(
      call(writer, 'content.create', { body: 'x', anonymous: true }),
    ).rejects.toMatchObject({ message: '这一份不支持匿名' })
  })

  it('rejects unknown methods and bad parameter shapes', async () => {
    const setup = await makeSetup([])
    await expect(call(setup, 'nope')).rejects.toMatchObject({ status: 404 })
    await expect(call(setup, 'store.set', { key: 'k' })).rejects.toMatchObject({ status: 400 })
    await expect(call(setup, 'content.create', { body: 1 })).rejects.toBeInstanceOf(PluginCallError)
  })
})

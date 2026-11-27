import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getPlugin, officialPlugins } from '../lib/plugins/registry'
import { createUser } from '../lib/users'
import { createCommunity } from '../lib/communities'
import {
  assertPluginEnabled,
  getEnabledPlugins,
  getInstalledPluginStates,
  installPlugin,
  joinPluginId,
  loadCommunityManifest,
  setPluginEnabled,
} from '../lib/plugins/host'

describe('official plugins', () => {
  it('ships invite-code, chat, and feed', () => {
    expect(Object.keys(officialPlugins).sort()).toEqual(['chat', 'feed', 'invite-code'])
  })

  it('marks chat as core and feed as anonymous-capable', () => {
    expect(officialPlugins.chat.core).toBe(true)
    expect(officialPlugins.feed.supportsAnonymous).toBe(true)
    expect(officialPlugins['invite-code'].surfaces).toContainEqual({ type: 'join' })
  })

  it('exposes a getter that throws on unknown ids', () => {
    expect(getPlugin('feed').id).toBe('feed')
    expect(() => getPlugin('nope')).toThrow('unknown_plugin')
  })
})

describe('plugin host', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'hicomu-plugins-'))
    process.env.HICOMU_DATA_DIR = dir
    await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  })

  afterEach(async () => {
    delete process.env.HICOMU_DATA_DIR
    await rm(dir, { recursive: true, force: true })
  })

  it('loads installed plugins and refuses unknown ones', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Host', slug: 'host-test' })
    const manifest = await loadCommunityManifest(community.id)
    expect(joinPluginId(manifest)).toBe('invite-code')
    const enabled = await getEnabledPlugins(community.id)
    expect(enabled.map((plugin) => plugin.id).sort()).toEqual(['chat', 'feed', 'invite-code'])
    await expect(assertPluginEnabled(community.id, 'nope')).rejects.toThrow('plugin_disabled')
  })

  it('round-trips enable/disable and refuses to disable core plugins', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Toggles', slug: 'toggle-test' })
    await setPluginEnabled(community.id, 'feed', false)
    expect((await getEnabledPlugins(community.id)).map((plugin) => plugin.id).sort()).toEqual(['chat', 'invite-code'])
    await expect(assertPluginEnabled(community.id, 'feed')).rejects.toThrow('plugin_disabled')
    await setPluginEnabled(community.id, 'feed', true)
    expect((await assertPluginEnabled(community.id, 'feed')).id).toBe('feed')
    await expect(setPluginEnabled(community.id, 'chat', false)).rejects.toThrow('core_plugin')
    expect((await assertPluginEnabled(community.id, 'chat')).core).toBe(true)
  })

  it('rejects unknown plugins before touching the manifest', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Unknown', slug: 'unknown-test' })
    await expect(setPluginEnabled(community.id, 'nope', true)).rejects.toThrow('unknown_plugin')
    await expect(installPlugin(community.id, 'nope')).rejects.toThrow('unknown_plugin')
  })

  it('installs idempotently and reports every installed plugin state', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'State', slug: 'state-test' })
    await installPlugin(community.id, 'feed')
    await installPlugin(community.id, 'feed')
    const manifest = await loadCommunityManifest(community.id)
    expect(manifest.plugins.filter((install) => install.id === 'feed')).toHaveLength(1)
    expect(manifest.layout).toContain('feed')
    const states = await getInstalledPluginStates(community.id)
    expect(states.map((state) => [state.plugin.id, state.enabled])).toEqual([
      ['invite-code', true],
      ['chat', true],
      ['feed', true],
    ])
    await expect(setPluginEnabled(community.id, 'nope', true)).rejects.toThrow('unknown_plugin')
  })
})

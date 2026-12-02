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
  saveCommunityManifest,
  setJoinPlugin,
  setPluginEnabled,
  updatePluginConfig,
} from '../lib/plugins/host'

describe('official plugins', () => {
  it('ships the M1 plugins, M2 blog/Q&A, the join plugins and the explore feed', () => {
    expect(Object.keys(officialPlugins).sort()).toEqual([
      'blog',
      'chat',
      'explore',
      'feed',
      'image-block',
      'invite-code',
      'join-request',
      'music',
      'open-join',
      'programs',
      'qa',
      'space-header',
      'text-block',
    ])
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
    expect(enabled.map((plugin) => plugin.id).sort()).toEqual([
      'chat',
      'feed',
      'invite-code',
      'space-header',
    ])
    await expect(assertPluginEnabled(community.id, 'nope')).rejects.toThrow('plugin_disabled')
  })

  it('round-trips enable/disable and refuses to disable core plugins', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Toggles', slug: 'toggle-test' })
    await setPluginEnabled(community.id, 'feed', false)
    expect((await getEnabledPlugins(community.id)).map((plugin) => plugin.id).sort()).toEqual([
      'chat',
      'invite-code',
      'space-header',
    ])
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
      ['space-header', true],
      ['invite-code', true],
      ['chat', true],
      ['feed', true],
    ])
    await expect(setPluginEnabled(community.id, 'nope', true)).rejects.toThrow('unknown_plugin')
  })

  it('does not lose updates when plugin toggles race on the same manifest', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Race', slug: 'race-test' })
    await installPlugin(community.id, 'feed')
    await Promise.all([
      setPluginEnabled(community.id, 'invite-code', false),
      setPluginEnabled(community.id, 'chat', true),
      setPluginEnabled(community.id, 'feed', false),
      installPlugin(community.id, 'feed'),
      setPluginEnabled(community.id, 'feed', true),
      setPluginEnabled(community.id, 'invite-code', true),
    ])
    const manifest = await loadCommunityManifest(community.id)
    expect(manifest.plugins.map((install) => [install.id, install.enabled])).toEqual([
      ['space-header', true],
      ['invite-code', true],
      ['chat', true],
      ['feed', true],
    ])
    expect(manifest.layout).toEqual(['space-header', 'chat', 'feed'])
  })

  it('skips registry-orphaned installs when resolving the join plugin', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Ghost', slug: 'ghost-test' })
    const manifest = await loadCommunityManifest(community.id)
    manifest.plugins.unshift({ id: 'ghost', version: '1.0.0', enabled: true, config: {} })
    await saveCommunityManifest(community.id, manifest)
    expect(joinPluginId(await loadCommunityManifest(community.id))).toBe('invite-code')
    expect(() => joinPluginId({ ...manifest, plugins: manifest.plugins.filter((item) => item.id === 'ghost') })).toThrow(
      'no_join_plugin',
    )
  })

  it('switches the active join plugin, installing it lazily', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Join switch', slug: 'join-switch' })
    await setJoinPlugin(community.id, 'join-request', 'alice')
    let manifest = await loadCommunityManifest(community.id)
    expect(manifest.joinPluginId).toBe('join-request')
    expect(manifest.plugins.find((item) => item.id === 'join-request')?.enabled).toBe(true)
    expect(joinPluginId(manifest)).toBe('join-request')

    // Switching back reuses the already-installed invite-code plugin; no duplicate install.
    await setJoinPlugin(community.id, 'invite-code', 'alice')
    manifest = await loadCommunityManifest(community.id)
    expect(manifest.joinPluginId).toBe('invite-code')
    expect(manifest.plugins.filter((item) => item.id === 'invite-code')).toHaveLength(1)

    await expect(setJoinPlugin(community.id, 'feed', 'alice')).rejects.toThrow('not_join_plugin')
  })

  it('repairs a missing layout entry and rejects config writes for unknown plugins', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Repair', slug: 'repair-test' })
    const manifest = await loadCommunityManifest(community.id)
    manifest.layout = manifest.layout.filter((id) => id !== 'feed')
    await saveCommunityManifest(community.id, manifest)
    await installPlugin(community.id, 'feed')
    expect((await loadCommunityManifest(community.id)).layout).toContain('feed')
    await expect(updatePluginConfig(community.id, 'nope', {})).rejects.toThrow('unknown_plugin')
    await updatePluginConfig(community.id, 'feed', { title: 'hi' })
    expect((await loadCommunityManifest(community.id)).plugins.find((item) => item.id === 'feed')?.config).toEqual({
      title: 'hi',
    })
  })
})

import type { PluginManifest } from '../types'

export const officialPlugins: Record<string, PluginManifest> = {
  'invite-code': {
    id: 'invite-code',
    name: '邀请码',
    version: '1.0.0',
    author: 'official',
    kind: 'official',
    icon: 'key',
    description: '用邀请码加入社区',
    surfaces: [{ type: 'join' }],
    permissions: ['members.admit'],
    storage: { scope: 'community', quotaBytes: 1024 * 1024 },
    configSchema: { type: 'object', properties: {} },
    visibility: { default: 'members', max: 'members' },
    supportsAnonymous: false,
    core: false,
  },
  chat: {
    id: 'chat',
    name: '群聊',
    version: '1.0.0',
    author: 'official',
    kind: 'official',
    icon: 'chat',
    description: '社区大群',
    surfaces: [
      { type: 'nav', label: '群聊', route: 'chat' },
      { type: 'home-module', slot: 'main', size: 'full' },
    ],
    permissions: ['members.read', 'content.write'],
    storage: { scope: 'community', quotaBytes: 10 * 1024 * 1024 },
    configSchema: { type: 'object', properties: {} },
    visibility: { default: 'members', max: 'members' },
    supportsAnonymous: false,
    core: true,
  },
  feed: {
    id: 'feed',
    name: '动态',
    version: '1.0.0',
    author: 'official',
    kind: 'official',
    icon: 'feed',
    description: '社区内的短内容流',
    surfaces: [
      { type: 'nav', label: '动态', route: 'feed' },
      { type: 'home-module', slot: 'main', size: 'full' },
    ],
    permissions: ['members.read', 'content.write', 'media.write'],
    storage: { scope: 'community', quotaBytes: 50 * 1024 * 1024 },
    configSchema: { type: 'object', properties: {} },
    // Public communities may opt individual posts into Explore; private/unlisted ones
    // are still clamped to members by `clampContentVisibility`.
    visibility: { default: 'members', max: 'public' },
    supportsAnonymous: true,
    core: false,
  },
}

export function getPlugin(id: string): PluginManifest {
  const plugin = officialPlugins[id]
  if (!plugin) throw new Error('unknown_plugin')
  return plugin
}

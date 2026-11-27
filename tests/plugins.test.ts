import { describe, expect, it } from 'vitest'
import { getPlugin, officialPlugins } from '../lib/plugins/registry'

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

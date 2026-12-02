import { describe, expect, it } from 'vitest'
import { mergeChatCache, readChatCache, writeChatCache } from '../lib/chat-cache'
import type { DMMessage } from '../lib/types'

function message(id: string, ts: number): DMMessage {
  return { id, from: 'alice', body: id, ts }
}

describe('conversation memory cache', () => {
  it('merges the cached list with a fresh server page', () => {
    const key = 'dm:alice:merge'
    writeChatCache(key, [message('one', 1), message('two', 2)])
    const merged = mergeChatCache(key, [message('two', 2), message('three', 3)])
    expect(merged.map((entry) => entry.id)).toEqual(['one', 'two', 'three'])
    expect(readChatCache(key).map((entry) => entry.id)).toEqual(['one', 'two', 'three'])
  })

  it('keeps only the newest 300 messages', () => {
    const key = 'chat:alice:large'
    const all = Array.from({ length: 350 }, (_, index) => message(`m${index}`, index))
    writeChatCache(key, all)
    const kept = readChatCache(key)
    expect(kept).toHaveLength(300)
    expect(kept[0].id).toBe('m50')
    expect(kept[kept.length - 1].id).toBe('m349')
  })

  it('evicts the least recently written conversations beyond 20', () => {
    for (let index = 0; index < 25; index++) {
      writeChatCache(`dm:alice:evict-${index}`, [message(`m${index}`, index)])
    }
    expect(readChatCache('dm:alice:evict-0')).toEqual([])
    expect(readChatCache('dm:alice:evict-24')).toHaveLength(1)
  })
})

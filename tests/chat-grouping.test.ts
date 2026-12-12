import { describe, expect, it } from 'vitest'
import {
  CHAT_GROUP_GAP_MS,
  formatChatDividerTime,
  formatMessageTime,
  isGroupedMessage,
  shouldShowTimeDivider,
} from '../lib/chat-grouping'

describe('chat-grouping', () => {
  it('shows time divider on first message, >5m gap, or day change', () => {
    const base = new Date(2026, 11, 7, 10, 0, 0).getTime()
    expect(shouldShowTimeDivider(undefined, { ts: base })).toBe(true)
    expect(shouldShowTimeDivider({ ts: base }, { ts: base + CHAT_GROUP_GAP_MS })).toBe(false)
    expect(shouldShowTimeDivider({ ts: base }, { ts: base + CHAT_GROUP_GAP_MS + 1 })).toBe(true)

    const late = new Date(2026, 11, 7, 23, 59, 0).getTime()
    const nextDay = new Date(2026, 11, 8, 0, 1, 0).getTime()
    expect(shouldShowTimeDivider({ ts: late }, { ts: nextDay })).toBe(true)
  })

  it('formats per-message time as HH:mm', () => {
    const ts = new Date(2026, 11, 7, 8, 5, 0).getTime()
    expect(formatMessageTime(ts)).toBe('08:05')
  })

  it('formats divider time relative to now', () => {
    const now = new Date(2026, 11, 7, 15, 0, 0).getTime()
    const today = new Date(2026, 11, 7, 9, 4, 0).getTime()
    const yesterday = new Date(2026, 11, 6, 21, 30, 0).getTime()
    const sameYear = new Date(2026, 10, 20, 14, 2, 0).getTime()
    const prevYear = new Date(2025, 4, 3, 7, 9, 0).getTime()

    expect(formatChatDividerTime(today, now)).toBe('09:04')
    expect(formatChatDividerTime(yesterday, now)).toBe('昨天 21:30')
    expect(formatChatDividerTime(sameYear, now)).toBe('11月20日 14:02')
    expect(formatChatDividerTime(prevYear, now)).toBe('2025年5月3日 07:09')
  })

  it('groups consecutive messages from same sender within 5m on same day', () => {
    const base = new Date(2026, 11, 7, 10, 0, 0).getTime()
    expect(isGroupedMessage({ from: 'alice', ts: base }, { from: 'alice', ts: base + 60_000 })).toBe(true)
    expect(isGroupedMessage({ from: 'alice', ts: base }, { from: 'bob', ts: base + 60_000 })).toBe(false)
    expect(
      isGroupedMessage({ from: 'alice', ts: base }, { from: 'alice', ts: base + CHAT_GROUP_GAP_MS + 1 }),
    ).toBe(false)
  })
})

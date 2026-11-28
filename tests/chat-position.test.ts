import { describe, expect, it } from 'vitest'
import type { DMMessage } from '../lib/types'
import { chooseEntryTarget, computeJumps, mergeMessagePages } from '../lib/chat-position'

const ME = 'alice'

function message(id: string, from: string, ts: number, mentions?: string[]): DMMessage {
  return { id, from, body: id, ts, ...(mentions ? { mentions } : {}) }
}

describe('chooseEntryTarget', () => {
  it('lands on the first unread message, skipping read history and my own sends', () => {
    const messages = [
      message('old', 'bob', 100),
      message('mine', ME, 200),
      message('first-unread', 'bob', 300),
      message('later', 'bob', 400),
    ]
    expect(chooseEntryTarget(messages, ME, 150)).toBe('first-unread')
  })

  it('prefers the earliest @ inside the unread window', () => {
    const messages = [
      message('plain-1', 'bob', 300),
      message('mention-1', 'bob', 400, [ME]),
      message('mention-2', 'bob', 500, [ME]),
    ]
    expect(chooseEntryTarget(messages, ME, 200)).toBe('mention-1')
  })

  it('ignores an @ that is already read', () => {
    const messages = [
      message('old-mention', 'bob', 100, [ME]),
      message('read', 'bob', 200),
      message('new', 'bob', 300),
    ]
    expect(chooseEntryTarget(messages, ME, 250)).toBe('new')
  })

  it('returns null when everything from other people is read', () => {
    const messages = [message('a', 'bob', 100), message('mine', ME, 200)]
    expect(chooseEntryTarget(messages, ME, 200)).toBeNull()
  })
})

describe('computeJumps', () => {
  it('reports only messages below the anchor when it lands on the first unread', () => {
    const messages = [
      message('read', 'bob', 100),
      message('anchor', 'bob', 200),
      message('mine', ME, 250),
      message('below-1', 'bob', 300),
      message('below-2', 'bob', 400),
    ]
    const jumps = computeJumps({ messages, currentUser: ME, readAt: 100, anchorId: 'anchor' })
    expect(jumps.map((j) => j.where)).toEqual(['below'])
    expect(jumps[0]).toMatchObject({ kind: 'unread', messageId: 'below-1', label: '2 条新消息' })
  })

  it('counts unread skipped by an @ jump as above, and the @ wins the above target', () => {
    const messages = [
      message('skipped-1', 'bob', 200),
      message('skipped-mention', 'bob', 300, [ME]),
      message('skipped-2', 'bob', 400),
      message('anchor-mention', 'bob', 500, [ME]),
    ]
    const jumps = computeJumps({
      messages,
      currentUser: ME,
      readAt: 100,
      anchorId: 'anchor-mention',
    })
    expect(jumps.map((j) => j.where)).toEqual(['above'])
    expect(jumps[0]).toMatchObject({
      kind: 'mention',
      messageId: 'skipped-mention',
      label: '@你 · 上方 3 条未读',
    })
  })

  it('hides the dismissed backlog but shows messages that arrive afterwards', () => {
    const before = [
      message('anchor', 'bob', 200),
      message('tail-1', 'bob', 300),
      message('tail-2', 'bob', 400),
    ]
    const dismissedThrough = { id: 'tail-2', ts: 400 }
    expect(
      computeJumps({ messages: before, currentUser: ME, readAt: 100, anchorId: 'anchor', dismissedThrough }),
    ).toEqual([])

    const after = [...before, message('new', 'bob', 500)]
    const jumps = computeJumps({ messages: after, currentUser: ME, readAt: 100, anchorId: 'anchor', dismissedThrough })
    expect(jumps.map((j) => j.where)).toEqual(['below'])
    expect(jumps[0]).toMatchObject({ kind: 'unread', messageId: 'new', label: '1 条新消息' })
  })

  it('does not re-count an already-seen previous anchor as unread above', () => {
    const messages = [
      message('skipped', 'bob', 200),
      message('seen-anchor', 'bob', 300),
      message('new-anchor', 'bob', 400),
      message('tail', 'bob', 500),
    ]
    const jumps = computeJumps({
      messages,
      currentUser: ME,
      readAt: 100,
      anchorId: 'new-anchor',
      seenIds: new Set(['seen-anchor', 'new-anchor']),
    })
    expect(jumps.find((j) => j.where === 'above')).toMatchObject({
      messageId: 'skipped',
      label: '1 条未读',
    })
    expect(jumps.find((j) => j.where === 'below')).toMatchObject({
      messageId: 'tail',
      label: '1 条新消息',
    })
  })

  it('sends a below chip to the earliest @ while still counting everyone', () => {
    const messages = [
      message('anchor', 'bob', 200),
      message('plain', 'bob', 300),
      message('mention', 'bob', 400, [ME]),
      message('later', 'bob', 500),
    ]
    const jumps = computeJumps({ messages, currentUser: ME, readAt: 100, anchorId: 'anchor' })
    expect(jumps[0]).toMatchObject({
      kind: 'mention',
      messageId: 'mention',
      label: '@你 · 下方 3 条新消息',
    })
  })

  it('never counts my own messages or messages at/below the read mark', () => {
    const messages = [
      message('anchor', 'bob', 100),
      message('mine', ME, 200),
      message('read-later', 'bob', 100),
      message('unread', 'bob', 300),
    ]
    const jumps = computeJumps({ messages, currentUser: ME, readAt: 100, anchorId: 'anchor' })
    expect(jumps).toHaveLength(1)
    expect(jumps[0]).toMatchObject({ where: 'below', messageId: 'unread', label: '1 条新消息' })
  })

  it('falls back to the dismissed timestamp when its message left the window', () => {
    const messages = [message('anchor', 'bob', 200), message('new', 'bob', 600)]
    const jumps = computeJumps({
      messages,
      currentUser: ME,
      readAt: 100,
      anchorId: 'anchor',
      dismissedThrough: { id: 'trimmed-away', ts: 500 },
    })
    expect(jumps.map((j) => j.messageId)).toEqual(['new'])
  })

  it('returns nothing before the entry anchor is known', () => {
    const messages = [message('a', 'bob', 100), message('b', 'bob', 200)]
    expect(computeJumps({ messages, currentUser: ME, readAt: 0, anchorId: null })).toEqual([])
  })
})

describe('mergeMessagePages', () => {
  it('keeps earlier pages and dedupes by id', () => {
    const older = [message('a', 'bob', 100), message('b', 'bob', 200)]
    const latest = [message('b', 'bob', 200), message('c', 'bob', 300)]
    expect(mergeMessagePages(older, latest).map((item) => item.id)).toEqual(['a', 'b', 'c'])
  })

  it('lets the incoming copy win for the same id', () => {
    const current = [message('a', 'bob', 100)]
    const incoming = [{ ...message('a', 'bob', 100), body: 'edited' }]
    expect(mergeMessagePages(current, incoming)[0].body).toBe('edited')
  })

  it('returns the current array untouched when nothing arrives', () => {
    const current = [message('a', 'bob', 100)]
    expect(mergeMessagePages(current, [])).toBe(current)
  })
})

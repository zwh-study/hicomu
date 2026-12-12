import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { addMember, createCommunity } from '../lib/communities'
import { listChatMessages, listChatMessagesPage, MESSAGE_RECALL_WINDOW_MS, recallChatMessage, sendChatMessage } from '../lib/chat'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-chat-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'eve', password: 'password123', displayName: 'Eve', avatarColor: '#ef4444' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('chat', () => {
  it('lets members send and read messages in order', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Chat', slug: 'chat-test' })
    await addMember(community.id, 'bob')
    await sendChatMessage({ spaceId: community.id, username: 'alice', body: 'hi' })
    await sendChatMessage({ spaceId: community.id, username: 'bob', body: 'hello' })
    const messages = await listChatMessages({ spaceId: community.id, username: 'alice' })
    expect(messages.map((message) => message.body)).toEqual(['hi', 'hello'])
    expect(messages.map((message) => message.from)).toEqual(['alice', 'bob'])
  })

  it('rejects non-members', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Chat2', slug: 'chat-test-2' })
    await expect(
      sendChatMessage({ spaceId: community.id, username: 'eve', body: 'nope' }),
    ).rejects.toThrow('not_a_member')
    await expect(
      listChatMessages({ spaceId: community.id, username: 'eve' }),
    ).rejects.toThrow('not_a_member')
  })

  it('trims bodies, rejects blanks, and enforces the 4000-char cap', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Chat3', slug: 'chat-test-3' })
    await sendChatMessage({ spaceId: community.id, username: 'alice', body: '  padded  ' })
    expect((await listChatMessages({ spaceId: community.id, username: 'alice' })).map((m) => m.body)).toEqual(['padded'])
    await expect(
      sendChatMessage({ spaceId: community.id, username: 'alice', body: '   ' }),
    ).rejects.toThrow('empty_message')
    await expect(
      sendChatMessage({ spaceId: community.id, username: 'alice', body: 'x'.repeat(4001) }),
    ).rejects.toThrow('message_too_long')
    // A 4000-char body is accepted; the call returns the stored message (Task: chat
    // gained quote/mention support, so sending now hands back what it wrote).
    await expect(
      sendChatMessage({ spaceId: community.id, username: 'alice', body: 'x'.repeat(4000) }),
    ).resolves.toMatchObject({ from: 'alice', body: 'x'.repeat(4000) })
  })

  it('caps list results with limit, keeping the most recent messages', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Chat4', slug: 'chat-test-4' })
    for (const body of ['one', 'two', 'three']) {
      await sendChatMessage({ spaceId: community.id, username: 'alice', body })
    }
    const messages = await listChatMessages({ spaceId: community.id, username: 'alice', limit: 2 })
    expect(messages.map((message) => message.body)).toEqual(['two', 'three'])
  })

  it('accepts images with an empty body, but only from this community', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Media', slug: 'chat-media-test' })
    const file = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png'
    const own = `/api/media/${community.id}/${file}`

    const message = await sendChatMessage({
      spaceId: community.id,
      username: 'alice',
      body: '',
      media: [own],
    })
    expect(message.body).toBe('')
    expect(message.media).toEqual([own])

    await expect(
      sendChatMessage({ spaceId: community.id, username: 'alice', body: '' }),
    ).rejects.toThrow('empty_message')
    await expect(
      sendChatMessage({
        spaceId: community.id,
        username: 'alice',
        body: 'x',
        media: [`/api/media/11111111-2222-3333-4444-555555555555/${file}`],
      }),
    ).rejects.toThrow('invalid_media')
    await expect(
      sendChatMessage({ spaceId: community.id, username: 'alice', body: 'x', media: 'nope' }),
    ).rejects.toThrow('invalid_media')
  })

  it('caps one message at nine images and drops duplicate URLs', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Media2', slug: 'chat-media-test-2' })
    const urls = Array.from(
      { length: 9 },
      (_, index) => `/api/media/${community.id}/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa${index}.png`,
    )
    const message = await sendChatMessage({
      spaceId: community.id,
      username: 'alice',
      body: '',
      media: [...urls, urls[0]],
    })
    expect(message.media).toHaveLength(9)

    await expect(
      sendChatMessage({
        spaceId: community.id,
        username: 'alice',
        body: '',
        media: [...urls, `/api/media/${community.id}/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab.png`],
      }),
    ).rejects.toThrow('too_many_media')
  })

  it('pages backward through history and reports hasMore', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Paging', slug: 'chat-paging-test' })
    for (const body of ['one', 'two', 'three', 'four', 'five']) {
      await sendChatMessage({ spaceId: community.id, username: 'alice', body })
    }

    const first = await listChatMessagesPage({ spaceId: community.id, username: 'alice', limit: 2 })
    expect(first.messages.map((message) => message.body)).toEqual(['four', 'five'])
    expect(first.hasMore).toBe(true)

    const second = await listChatMessagesPage({
      spaceId: community.id,
      username: 'alice',
      limit: 2,
      beforeMessageId: first.messages[0].id,
    })
    expect(second.messages.map((message) => message.body)).toEqual(['two', 'three'])
    expect(second.hasMore).toBe(true)

    const third = await listChatMessagesPage({
      spaceId: community.id,
      username: 'alice',
      limit: 2,
      beforeMessageId: second.messages[0].id,
    })
    expect(third.messages.map((message) => message.body)).toEqual(['one'])
    expect(third.hasMore).toBe(false)

    const beyond = await listChatMessagesPage({
      spaceId: community.id,
      username: 'alice',
      limit: 2,
      beforeMessageId: third.messages[0].id,
    })
    expect(beyond.messages).toEqual([])
    expect(beyond.hasMore).toBe(false)

    await expect(
      listChatMessagesPage({ spaceId: community.id, username: 'alice', beforeMessageId: 'nope' }),
    ).rejects.toThrow('message_not_found')
  })

  it('recalls own message within 5 minutes and rejects others or expired messages', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Chat', slug: 'chat-recall' })
    await addMember(community.id, 'bob')

    const msg = await sendChatMessage({ spaceId: community.id, username: 'alice', body: '发错了' })
    const oldMsg = await sendChatMessage({ spaceId: community.id, username: 'alice', body: '旧消息' })

    // Other user cannot recall Alice's message
    await expect(
      recallChatMessage({ spaceId: community.id, username: 'bob', messageId: msg.id, now: msg.ts + 1000 }),
    ).rejects.toThrow('forbidden')

    // Expired after 5 minutes
    await expect(
      recallChatMessage({
        spaceId: community.id,
        username: 'alice',
        messageId: oldMsg.id,
        now: oldMsg.ts + MESSAGE_RECALL_WINDOW_MS + 1,
      }),
    ).rejects.toThrow('recall_expired')

    // Within 5 minutes succeeds and clears body
    const recalled = await recallChatMessage({
      spaceId: community.id,
      username: 'alice',
      messageId: msg.id,
      now: msg.ts + 60_000,
    })
    expect(recalled.recalledAt).toBe(msg.ts + 60_000)
    expect(recalled.body).toBe('')

    const listed = await listChatMessages({ spaceId: community.id, username: 'bob' })
    expect(listed.find((m) => m.id === msg.id)?.body).toBe('')
    expect(listed.find((m) => m.id === msg.id)?.recalledAt).toBe(msg.ts + 60_000)
  })
})

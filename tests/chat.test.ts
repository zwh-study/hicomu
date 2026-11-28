import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { addMember, createCommunity } from '../lib/communities'
import { listChatMessages, sendChatMessage } from '../lib/chat'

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
    await sendChatMessage({ communityId: community.id, username: 'alice', body: 'hi' })
    await sendChatMessage({ communityId: community.id, username: 'bob', body: 'hello' })
    const messages = await listChatMessages({ communityId: community.id, username: 'alice' })
    expect(messages.map((message) => message.body)).toEqual(['hi', 'hello'])
    expect(messages.map((message) => message.from)).toEqual(['alice', 'bob'])
  })

  it('rejects non-members', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Chat2', slug: 'chat-test-2' })
    await expect(
      sendChatMessage({ communityId: community.id, username: 'eve', body: 'nope' }),
    ).rejects.toThrow('not_a_member')
    await expect(
      listChatMessages({ communityId: community.id, username: 'eve' }),
    ).rejects.toThrow('not_a_member')
  })

  it('trims bodies, rejects blanks, and enforces the 4000-char cap', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Chat3', slug: 'chat-test-3' })
    await sendChatMessage({ communityId: community.id, username: 'alice', body: '  padded  ' })
    expect((await listChatMessages({ communityId: community.id, username: 'alice' })).map((m) => m.body)).toEqual(['padded'])
    await expect(
      sendChatMessage({ communityId: community.id, username: 'alice', body: '   ' }),
    ).rejects.toThrow('empty_message')
    await expect(
      sendChatMessage({ communityId: community.id, username: 'alice', body: 'x'.repeat(4001) }),
    ).rejects.toThrow('message_too_long')
    // A 4000-char body is accepted; the call returns the stored message (Task: chat
    // gained quote/mention support, so sending now hands back what it wrote).
    await expect(
      sendChatMessage({ communityId: community.id, username: 'alice', body: 'x'.repeat(4000) }),
    ).resolves.toMatchObject({ from: 'alice', body: 'x'.repeat(4000) })
  })

  it('caps list results with limit, keeping the most recent messages', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Chat4', slug: 'chat-test-4' })
    for (const body of ['one', 'two', 'three']) {
      await sendChatMessage({ communityId: community.id, username: 'alice', body })
    }
    const messages = await listChatMessages({ communityId: community.id, username: 'alice', limit: 2 })
    expect(messages.map((message) => message.body)).toEqual(['two', 'three'])
  })
})

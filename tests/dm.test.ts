import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { addMember, createCommunity, leaveCommunity } from '../lib/communities'
import { addFriend, areFriends, listDMMessages, listDMMessagesPage, listThreads, openDM, pairKey, recallDMMessage, sendDM } from '../lib/dm'
import { MESSAGE_RECALL_WINDOW_MS } from '../lib/chat'
import { listContacts } from '../lib/contacts'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-dm-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'eve', password: 'password123', displayName: 'Eve', avatarColor: '#ef4444' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('dm', () => {
  it('lets members of the same community DM each other', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'DM', slug: 'dm-test' })
    await addMember(community.id, 'bob')
    await sendDM({ from: 'alice', to: 'bob', body: 'hi', originSpaceId: community.id })
    expect(await areFriends('alice', 'bob')).toBe(true)
    const threads = await listThreads('alice')
    expect(threads).toHaveLength(1)
    expect((await listDMMessages(threads[0].id, 'alice')).map((message) => message.body)).toEqual(['hi'])
    await expect(listDMMessages(threads[0].id, 'eve')).rejects.toThrow('forbidden')
  })

  it('keeps the DM relationship after leaving the community', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'DM2', slug: 'dm-test-2' })
    await addMember(community.id, 'bob')
    await sendDM({ from: 'alice', to: 'bob', body: 'hi', originSpaceId: community.id })
    await addMember(community.id, 'eve')
    await leaveCommunity(community.id, 'bob')
    await leaveCommunity(community.id, 'eve')
    expect(await areFriends('alice', 'bob')).toBe(true)
    const contactsAfter = await listContacts('alice')
    expect(contactsAfter.friends.map((user) => user.username)).toContain('bob')
    await sendDM({ from: 'alice', to: 'bob', body: 'still here' })
    await expect(sendDM({ from: 'alice', to: 'eve', body: 'nope' })).rejects.toThrow('dm_not_allowed')
  })

  it('lists friends and current community members separately', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Contacts', slug: 'contacts-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'eve')
    await sendDM({ from: 'alice', to: 'bob', body: 'hi', originSpaceId: community.id })
    const contacts = await listContacts('alice')
    expect(contacts.friends.map((user) => user.username)).toContain('bob')
    expect(contacts.communityMembers.map((user) => user.username).sort()).toEqual(['eve'])
  })
})

describe('dm details', () => {
  it('builds a stable pair key regardless of argument order', () => {
    expect(pairKey('zoe', 'amy')).toBe('amy|zoe')
    expect(pairKey('amy', 'zoe')).toBe(pairKey('zoe', 'amy'))
  })

  it('rejects empty, oversized, and self messages', async () => {
    await expect(sendDM({ from: 'alice', to: 'bob', body: '   ' })).rejects.toThrow('empty_message')
    await expect(sendDM({ from: 'alice', to: 'bob', body: 'x'.repeat(4001) })).rejects.toThrow('message_too_long')
    await expect(sendDM({ from: 'alice', to: 'alice', body: 'hi' })).rejects.toThrow('cannot_dm_self')
  })

  it('rejects a DM with no shared community and no relation', async () => {
    await expect(sendDM({ from: 'alice', to: 'bob', body: 'hi' })).rejects.toThrow('dm_not_allowed')
  })

  it('lets either side start the first DM and trims the body', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Trim', slug: 'trim-test' })
    await addMember(community.id, 'bob')
    await sendDM({ from: 'bob', to: 'alice', body: '  hello  ' })
    expect(await areFriends('alice', 'bob')).toBe(true)
    const threads = await listThreads('alice')
    expect(threads[0].a).toBe('alice')
    expect(threads[0].b).toBe('bob')
    expect((await listDMMessages(threads[0].id, 'bob')).map((message) => message.body)).toEqual(['hello'])
  })

  it('opens an empty thread without a first message, idempotently', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Open', slug: 'open-test' })
    await addMember(community.id, 'bob')

    const first = await openDM({ from: 'alice', to: 'bob', originSpaceId: community.id })
    expect(typeof first.threadId).toBe('string')
    expect(await areFriends('alice', 'bob')).toBe(true)

    const threads = await listThreads('alice')
    expect(threads).toHaveLength(1)
    expect(threads[0].id).toBe(first.threadId)
    expect(await listDMMessages(first.threadId, 'alice')).toEqual([])

    // Re-opening from the other side returns the same thread, not a second one.
    const second = await openDM({ from: 'bob', to: 'alice' })
    expect(second.threadId).toBe(first.threadId)
    expect(await listThreads('bob')).toHaveLength(1)

    // A thread that already has messages is reused too.
    await sendDM({ from: 'alice', to: 'bob', body: 'first words' })
    const third = await openDM({ from: 'alice', to: 'bob' })
    expect(third.threadId).toBe(first.threadId)
    expect(await listThreads('alice')).toHaveLength(1)
  })

  it('rejects opening against self, strangers, and unknown users', async () => {
    await expect(openDM({ from: 'alice', to: 'alice' })).rejects.toThrow('cannot_dm_self')
    await expect(openDM({ from: 'alice', to: 'bob' })).rejects.toThrow('dm_not_allowed')
    await expect(openDM({ from: 'alice', to: 'nobody' })).rejects.toThrow('user_not_found')
  })

  it('creates a relation on an explicit addFriend, independent of any message', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Add', slug: 'add-friend-test' })
    await addMember(community.id, 'bob')
    await addFriend('alice', 'bob', community.id)
    expect(await areFriends('alice', 'bob')).toBe(true)
    expect(await listThreads('alice')).toHaveLength(0)
    await leaveCommunity(community.id, 'bob')
    expect(await areFriends('alice', 'bob')).toBe(true)
    await sendDM({ from: 'alice', to: 'bob', body: 'after leave' })
    expect(await listThreads('alice')).toHaveLength(1)
  })

  it('refuses addFriend without a shared community', async () => {
    await expect(addFriend('alice', 'bob')).rejects.toThrow('dm_not_allowed')
  })

  it('orders threads by the latest message', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Order', slug: 'order-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'eve')
    await sendDM({ from: 'alice', to: 'bob', body: 'one', originSpaceId: community.id })
    await new Promise((resolve) => setTimeout(resolve, 5))
    await sendDM({ from: 'alice', to: 'eve', body: 'two', originSpaceId: community.id })
    const threads = await listThreads('alice')
    expect(threads.map((thread) => thread.b)).toEqual(['eve', 'bob'])
    await sendDM({ from: 'alice', to: 'bob', body: 'three' })
    expect((await listThreads('alice')).map((thread) => thread.b)).toEqual(['bob', 'eve'])
  })

  it('does not show friends as community members once they leave every shared community', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Leave2', slug: 'leave-two-test' })
    await addMember(community.id, 'bob')
    await sendDM({ from: 'alice', to: 'bob', body: 'hi', originSpaceId: community.id })
    await leaveCommunity(community.id, 'bob')
    const contacts = await listContacts('alice')
    expect(contacts.friends.map((user) => user.username)).toEqual(['bob'])
    expect(contacts.communityMembers).toEqual([])
  })

  it('accepts images with an empty body, but only from this thread', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'DMMedia', slug: 'dm-media-test' })
    await addMember(community.id, 'bob')
    const { threadId } = await openDM({ from: 'alice', to: 'bob', originSpaceId: community.id })
    const file = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jpg'
    const own = `/api/dm-media/${threadId}/${file}`

    const message = await sendDM({ from: 'alice', to: 'bob', body: '', media: [own] })
    expect(message.body).toBe('')
    expect(message.media).toEqual([own])

    await expect(sendDM({ from: 'alice', to: 'bob', body: '' })).rejects.toThrow('empty_message')
    await expect(
      sendDM({
        from: 'alice',
        to: 'bob',
        body: 'x',
        media: [`/api/dm-media/${'0'.repeat(32)}/${file}`],
      }),
    ).rejects.toThrow('invalid_media')
    await expect(
      sendDM({ from: 'alice', to: 'bob', body: 'x', media: [`/api/media/${community.id}/${file}`] }),
    ).rejects.toThrow('invalid_media')
  })

  it('pages DM history backward and reports hasMore', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'DMPaging', slug: 'dm-paging-test' })
    await addMember(community.id, 'bob')
    const { threadId } = await openDM({ from: 'alice', to: 'bob', originSpaceId: community.id })
    for (const body of ['one', 'two', 'three', 'four', 'five']) {
      await sendDM({ from: 'alice', to: 'bob', body })
    }

    const first = await listDMMessagesPage({ threadId, viewer: 'alice', limit: 2 })
    expect(first.messages.map((message) => message.body)).toEqual(['four', 'five'])
    expect(first.hasMore).toBe(true)

    const second = await listDMMessagesPage({
      threadId,
      viewer: 'bob',
      limit: 2,
      beforeMessageId: first.messages[0].id,
    })
    expect(second.messages.map((message) => message.body)).toEqual(['two', 'three'])
    expect(second.hasMore).toBe(true)

    const third = await listDMMessagesPage({
      threadId,
      viewer: 'alice',
      limit: 2,
      beforeMessageId: second.messages[0].id,
    })
    expect(third.messages.map((message) => message.body)).toEqual(['one'])
    expect(third.hasMore).toBe(false)

    await expect(
      listDMMessagesPage({ threadId, viewer: 'eve', limit: 2 }),
    ).rejects.toThrow('forbidden')
  })

  it('recalls own DM within 5 minutes, updates thread preview, and rejects expired or foreign recalls', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'DM Recall', slug: 'dm-recall' })
    await addMember(community.id, 'bob')
    const { threadId } = await openDM({ from: 'alice', to: 'bob' })

    const first = await sendDM({ from: 'alice', to: 'bob', body: '第一句' })
    const latest = await sendDM({ from: 'alice', to: 'bob', body: '撤回这句' })

    await expect(
      recallDMMessage({ threadId, username: 'bob', messageId: latest.id, now: latest.ts + 1000 }),
    ).rejects.toThrow('forbidden')

    await expect(
      recallDMMessage({
        threadId,
        username: 'alice',
        messageId: first.id,
        now: first.ts + MESSAGE_RECALL_WINDOW_MS + 1,
      }),
    ).rejects.toThrow('recall_expired')

    const recalled = await recallDMMessage({
      threadId,
      username: 'alice',
      messageId: latest.id,
      now: latest.ts + 30_000,
    })
    expect(recalled.recalledAt).toBe(latest.ts + 30_000)
    expect(recalled.body).toBe('')

    const threads = await listThreads('bob')
    expect(threads.find((t) => t.id === threadId)?.lastBody).toBe('撤回了一条消息')
  })
})

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { addMember, createCommunity, leaveCommunity } from '../lib/communities'
import { addFriend, areFriends, listDMMessages, listThreads, pairKey, sendDM } from '../lib/dm'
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
    await sendDM({ from: 'alice', to: 'bob', body: 'hi', originCommunityId: community.id })
    expect(await areFriends('alice', 'bob')).toBe(true)
    const threads = await listThreads('alice')
    expect(threads).toHaveLength(1)
    expect((await listDMMessages(threads[0].id, 'alice')).map((message) => message.body)).toEqual(['hi'])
    await expect(listDMMessages(threads[0].id, 'eve')).rejects.toThrow('forbidden')
  })

  it('keeps the DM relationship after leaving the community', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'DM2', slug: 'dm-test-2' })
    await addMember(community.id, 'bob')
    await sendDM({ from: 'alice', to: 'bob', body: 'hi', originCommunityId: community.id })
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
    await sendDM({ from: 'alice', to: 'bob', body: 'hi', originCommunityId: community.id })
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
    await sendDM({ from: 'alice', to: 'bob', body: 'one', originCommunityId: community.id })
    await new Promise((resolve) => setTimeout(resolve, 5))
    await sendDM({ from: 'alice', to: 'eve', body: 'two', originCommunityId: community.id })
    const threads = await listThreads('alice')
    expect(threads.map((thread) => thread.b)).toEqual(['eve', 'bob'])
    await sendDM({ from: 'alice', to: 'bob', body: 'three' })
    expect((await listThreads('alice')).map((thread) => thread.b)).toEqual(['bob', 'eve'])
  })

  it('does not show friends as community members once they leave every shared community', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Leave2', slug: 'leave-two-test' })
    await addMember(community.id, 'bob')
    await sendDM({ from: 'alice', to: 'bob', body: 'hi', originCommunityId: community.id })
    await leaveCommunity(community.id, 'bob')
    const contacts = await listContacts('alice')
    expect(contacts.friends.map((user) => user.username)).toEqual(['bob'])
    expect(contacts.communityMembers).toEqual([])
  })
})

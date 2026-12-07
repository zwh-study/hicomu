import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, loadUsers, saveUsers } from '../lib/users'
import { addMember, createCommunity } from '../lib/communities'
import { computeSiteStats } from '../lib/site-stats'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-stats-'))
  process.env.HICOMU_DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('site-stats', () => {
  it('computes user counts, DAU/WAU/MAU, and community member counts', async () => {
    const day = 24 * 60 * 60 * 1000
    const now = new Date(2026, 11, 7, 12, 0, 0).getTime()

    await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
    await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#10b981' })
    await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })

    // Adjust timestamps to simulate different activity windows
    const users = await loadUsers()
    for (const u of users) {
      if (u.username === 'alice') {
        u.createdAt = now - 20 * day
        u.lastSeenAt = now - 2 * 60 * 60 * 1000 // today
      } else if (u.username === 'bob') {
        u.createdAt = now - 40 * day
        u.lastSeenAt = now - 3 * day // within 7d, not today
      } else if (u.username === 'carol') {
        u.createdAt = now - 40 * day
        u.lastSeenAt = now - 15 * day // within 30d, not 7d
      }
    }
    await saveUsers(users)

    const pub = await createCommunity({ owner: 'alice', name: 'Public', slug: 'pub', visibility: 'public' })
    const priv = await createCommunity({ owner: 'bob', name: 'Private', slug: 'priv', visibility: 'private' })
    await addMember(pub.id, 'bob')
    await addMember(pub.id, 'carol')

    const stats = await computeSiteStats(now)
    expect(stats.totalUsers).toBe(3)
    expect(stats.dauToday).toBe(1)
    expect(stats.dau24h).toBe(1)
    expect(stats.wau7d).toBe(2)
    expect(stats.mau30d).toBe(3)
    expect(stats.newUsersToday).toBe(0)

    expect(stats.totalCommunities).toBe(2)
    expect(stats.publicCommunities).toBe(1)
    expect(stats.privateCommunities).toBe(1)
    expect(stats.totalMemberships).toBe(4)

    expect(stats.communities[0]).toMatchObject({
      id: pub.id,
      memberCount: 3,
      active7dCount: 2,
    })
    expect(stats.communities[1]).toMatchObject({
      id: priv.id,
      memberCount: 1,
      active7dCount: 1,
    })
  })
})

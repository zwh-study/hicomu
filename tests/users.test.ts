import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser, publicUser } from '../lib/users'
import { consumeSiteInvite, mintSiteInvite } from '../lib/site-invites'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-users-'))
  process.env.HICOMU_DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('users', () => {
  it('creates a user and rejects duplicates', async () => {
    const user = await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
    expect(user.username).toBe('alice')
    expect(publicUser(user)).not.toHaveProperty('passwordHash')
    await expect(
      createUser({ username: 'alice', password: 'password123', displayName: 'Alice 2', avatarColor: '#ef4444' }),
    ).rejects.toThrow('username_taken')
  })

  it('consumes a site invite exactly once', async () => {
    const code = await mintSiteInvite({ createdBy: 'cli', maxUses: 1 })
    expect(await consumeSiteInvite(code)).toBe(true)
    expect(await consumeSiteInvite(code)).toBe(false)
  })

  it('finds only existing users', async () => {
    await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
    expect((await findUser('bob'))?.username).toBe('bob')
    expect(await findUser('nobody')).toBeNull()
  })
})

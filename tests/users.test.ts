import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createUser, findUser, isValidPassword, isValidUsername, publicUser, updateProfile } from '../lib/users'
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
    expect(publicUser(user)).not.toHaveProperty('passwordSalt')
    await expect(
      createUser({ username: 'alice', password: 'password123', displayName: 'Alice 2', avatarColor: '#ef4444' }),
    ).rejects.toThrow('username_taken')
  })

  it('rejects an avatar color that is not a hex color', async () => {
    await expect(
      createUser({
        username: 'eve',
        password: 'password123',
        displayName: 'Eve',
        avatarColor: 'red;background:url(x)',
      }),
    ).rejects.toThrow('invalid_avatar_color')
    expect(await findUser('eve')).toBeNull()
  })

  it('never creates an admin through the public path', async () => {
    const sneaky = {
      username: 'sneaky',
      password: 'password123',
      displayName: 'Sneaky',
      avatarColor: '#3b82f6',
      siteRole: 'admin',
    }
    const user = await createUser(sneaky as never)
    expect(user.siteRole).toBe('user')
  })

  it('creates an admin only through createAdminUser', async () => {
    const admin = await createAdminUser({
      username: 'root',
      password: 'password123',
      displayName: 'Root',
      avatarColor: '#111111',
    })
    expect(admin.siteRole).toBe('admin')
  })

  it('caps display names at 32 characters', async () => {
    const user = await createUser({
      username: 'longname',
      password: 'password123',
      displayName: 'x'.repeat(50),
      avatarColor: '#3b82f6',
    })
    expect(user.displayName).toBe('x'.repeat(32))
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

  it('exposes username and password validation matching create rules', () => {
    expect(isValidUsername('alice')).toBe(true)
    expect(isValidUsername('ab')).toBe(false)
    expect(isValidUsername('BAD NAME')).toBe(false)
    expect(isValidPassword('password')).toBe(true)
    expect(isValidPassword('short')).toBe(false)
  })

  it('updates display name, avatar colour and avatar image with validation', async () => {
    await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
    const url = '/api/avatars/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png'
    const updated = await updateProfile('alice', {
      displayName: '  Alice New  ',
      avatarColor: '#112233',
      avatarImage: url,
    })
    expect(updated.displayName).toBe('Alice New')
    expect(updated.avatarColor).toBe('#112233')
    expect(updated.avatarImage).toBe(url)
    expect(publicUser(updated).avatarImage).toBe(url)

    await expect(updateProfile('alice', { displayName: '   ' })).rejects.toThrow('invalid_display_name')
    await expect(updateProfile('alice', { avatarColor: 'red' })).rejects.toThrow('invalid_avatar_color')
    await expect(updateProfile('alice', { avatarImage: 'https://evil.test/x.png' })).rejects.toThrow(
      'invalid_avatar_image',
    )

    const cleared = await updateProfile('alice', { avatarImage: null })
    expect(cleared.avatarImage).toBeNull()
    expect((await findUser('alice'))?.displayName).toBe('Alice New')
  })
})

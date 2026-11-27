import { hashPassword, verifyPassword } from './auth'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import type { PublicUser, SiteRole, User } from './types'

type UsersFile = { users: User[] }

const USERNAME_RE = /^[a-z0-9_]{3,24}$/
const AVATAR_COLOR_RE = /^#[0-9a-f]{6}$/i
const DISPLAY_NAME_MAX = 32

export function isValidUsername(username: string): boolean {
  return USERNAME_RE.test(username)
}

export function isValidPassword(password: string): boolean {
  return password.length >= 8
}

export function publicUser(user: User): PublicUser {
  return {
    username: user.username,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    siteRole: user.siteRole,
  }
}

export async function loadUsers(): Promise<User[]> {
  return (await readJson<UsersFile>(p.users(), { users: [] })).users
}

export async function saveUsers(users: User[]): Promise<void> {
  await writeJsonAtomic(p.users(), { users })
}

export async function findUser(username: string): Promise<User | null> {
  return (await loadUsers()).find((user) => user.username === username) ?? null
}

type CreateUserInput = {
  username: string
  password: string
  displayName: string
  avatarColor: string
}

async function insertUser(input: CreateUserInput, siteRole: SiteRole): Promise<User> {
  if (!isValidUsername(input.username)) throw new Error('invalid_username')
  if (!isValidPassword(input.password)) throw new Error('weak_password')
  if (!AVATAR_COLOR_RE.test(input.avatarColor)) throw new Error('invalid_avatar_color')
  return withLock(p.users(), async () => {
    const users = await loadUsers()
    if (users.some((user) => user.username === input.username)) throw new Error('username_taken')
    const { hash, salt } = hashPassword(input.password)
    const now = Date.now()
    const user: User = {
      username: input.username,
      displayName: input.displayName.trim().slice(0, DISPLAY_NAME_MAX) || input.username,
      avatarColor: input.avatarColor,
      passwordHash: hash,
      passwordSalt: salt,
      siteRole,
      createdAt: now,
      lastSeenAt: now,
    }
    users.push(user)
    await saveUsers(users)
    return user
  })
}

export async function createUser(input: CreateUserInput): Promise<User> {
  return insertUser(input, 'user')
}

export async function createAdminUser(input: CreateUserInput): Promise<User> {
  return insertUser(input, 'admin')
}

export async function authenticate(username: string, password: string): Promise<User | null> {
  const user = await findUser(username)
  if (!user) return null
  return verifyPassword(password, user.passwordSalt, user.passwordHash) ? user : null
}

export async function touchLastSeen(username: string, now = Date.now()): Promise<void> {
  await withLock(p.users(), async () => {
    const users = await loadUsers()
    const user = users.find((item) => item.username === username)
    if (!user) return
    if (now - user.lastSeenAt < 60 * 60 * 1000) return
    user.lastSeenAt = now
    await saveUsers(users)
  })
}

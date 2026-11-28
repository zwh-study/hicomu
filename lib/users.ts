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

/** The one place a private User becomes a displayable identity. */
export function publicUser(user: User): PublicUser {
  return {
    username: user.username,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    avatarImage: user.avatarImage ?? null,
    siteRole: user.siteRole,
  }
}

const AVATAR_URL_RE = /^\/api\/avatars\/[a-f0-9-]+\.(png|jpg|webp|gif)$/i

/**
 * Update the fields the owner edits on 我的. The avatar image is uploaded separately
 * (POST /api/avatars) and then referenced here, so this only validates that the URL is
 * one of our own avatar files.
 */
export async function updateProfile(
  username: string,
  patch: { displayName?: unknown; avatarColor?: unknown; avatarImage?: unknown },
): Promise<User> {
  return withLock(p.users(), async () => {
    const users = await loadUsers()
    const user = users.find((item) => item.username === username)
    if (!user) throw new Error('user_not_found')

    if (patch.displayName !== undefined) {
      if (typeof patch.displayName !== 'string') throw new Error('invalid_display_name')
      const name = patch.displayName.trim().slice(0, DISPLAY_NAME_MAX)
      if (!name) throw new Error('invalid_display_name')
      user.displayName = name
    }
    if (patch.avatarColor !== undefined) {
      if (typeof patch.avatarColor !== 'string' || !AVATAR_COLOR_RE.test(patch.avatarColor)) {
        throw new Error('invalid_avatar_color')
      }
      user.avatarColor = patch.avatarColor
    }
    if (patch.avatarImage !== undefined) {
      if (
        patch.avatarImage !== null &&
        (typeof patch.avatarImage !== 'string' || !AVATAR_URL_RE.test(patch.avatarImage))
      ) {
        throw new Error('invalid_avatar_image')
      }
      user.avatarImage = patch.avatarImage as string | null
    }

    await saveUsers(users)
    return user
  })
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

/**
 * A salt/hash pair used only to burn the same time when the account does not exist.
 *
 * Without this, `authenticate` returns in about a millisecond for an unknown username
 * (a file lookup) and takes tens of milliseconds for a known one (scrypt). Anyone could
 * time the endpoint and enumerate who has an account here, which hands an attacker a
 * shortlist for the next step.
 *
 * The pair is meaningless — a password could only "match" it with scrypt-collision
 * odds — it exists purely so both branches run one derivation. Hashing it once at
 * module load also keeps the cost identical rather than doing extra work per request.
 */
const DUMMY = hashPassword('hicomu-dummy-password-never-used')

export async function authenticate(username: string, password: string): Promise<User | null> {
  const user = await findUser(username)
  if (!user) {
    // Unknown account: do the same work as a wrong password so timing cannot tell them
    // apart. The result is discarded — nothing can match this pair.
    verifyPassword(password, DUMMY.salt, DUMMY.hash)
    return null
  }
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

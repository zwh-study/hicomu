import { shortCode } from './ids'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import type { SiteInvite } from './types'

type InvitesFile = { invites: SiteInvite[] }

/** Every account may mint this many registration invites per calendar month. */
export const MONTHLY_INVITE_LIMIT = 5
/** Monthly invites last a full month, unlike the site admin's short-lived codes. */
export const MONTHLY_INVITE_TTL_MS = 30 * 24 * 60 * 60 * 1000

async function load(): Promise<SiteInvite[]> {
  return (await readJson<InvitesFile>(p.siteInvites(), { invites: [] })).invites
}

async function save(invites: SiteInvite[]): Promise<void> {
  await writeJsonAtomic(p.siteInvites(), { invites })
}

function newestFirst(a: SiteInvite, b: SiteInvite): number {
  return (b.createdAt ?? b.expiresAt) - (a.createdAt ?? a.expiresAt)
}

/** Calendar month in the server's timezone (the deployment is in China). */
function monthStart(now: number): number {
  const date = new Date(now)
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime()
}

export function siteInviteUsable(invite: SiteInvite, now = Date.now()): boolean {
  return invite.expiresAt > now && invite.uses < invite.maxUses
}

/** Every site invite, newest first. Callers must be site admins — the codes are secrets. */
export async function listSiteInvites(): Promise<SiteInvite[]> {
  return [...(await load())].sort(newestFirst)
}

/** A single user's own codes; regular users must never see anyone else's. */
export async function listSiteInvitesForUser(username: string): Promise<SiteInvite[]> {
  return (await load()).filter((invite) => invite.createdBy === username).sort(newestFirst)
}

export interface MonthlyInviteState {
  limit: number
  used: number
  remaining: number
  /** The current month's first instant, for display/debugging. */
  monthStart: number
}

export async function userMonthlyInviteState(
  username: string,
  now = Date.now(),
): Promise<MonthlyInviteState> {
  const from = monthStart(now)
  const used = (await load()).filter(
    (invite) =>
      invite.createdBy === username &&
      typeof invite.createdAt === 'number' &&
      invite.createdAt >= from,
  ).length
  return {
    limit: MONTHLY_INVITE_LIMIT,
    used,
    remaining: Math.max(0, MONTHLY_INVITE_LIMIT - used),
    monthStart: from,
  }
}

/**
 * Mint one code against this user's monthly quota. The count and the append share one
 * lock: two concurrent taps must not slip past the limit between them.
 */
export async function mintUserMonthlyInvite(input: {
  username: string
  now?: number
}): Promise<SiteInvite> {
  return withLock(p.siteInvites(), async () => {
    const now = input.now ?? Date.now()
    const from = monthStart(now)
    const invites = await load()
    const used = invites.filter(
      (invite) =>
        invite.createdBy === input.username &&
        typeof invite.createdAt === 'number' &&
        invite.createdAt >= from,
    ).length
    if (used >= MONTHLY_INVITE_LIMIT) throw new Error('monthly_invite_limit')
    const invite: SiteInvite = {
      code: shortCode(10),
      createdBy: input.username,
      createdAt: now,
      expiresAt: now + MONTHLY_INVITE_TTL_MS,
      maxUses: 1,
      uses: 0,
    }
    invites.push(invite)
    await save(invites)
    return invite
  })
}

export async function mintSiteInvite(input: {
  createdBy: string
  maxUses?: number
  ttlMs?: number
}): Promise<string> {
  return withLock(p.siteInvites(), async () => {
    const invites = await load()
    const code = shortCode(10)
    invites.push({
      code,
      createdBy: input.createdBy,
      createdAt: Date.now(),
      expiresAt: Date.now() + (input.ttlMs ?? 7 * 24 * 60 * 60 * 1000),
      maxUses: input.maxUses ?? 1,
      uses: 0,
    })
    await save(invites)
    return code
  })
}

export async function consumeSiteInvite(code: string, now = Date.now()): Promise<boolean> {
  return withLock(p.siteInvites(), async () => {
    const invites = await load()
    const invite = invites.find((item) => item.code === code)
    if (!invite || !siteInviteUsable(invite, now)) return false
    invite.uses += 1
    await save(invites)
    return true
  })
}

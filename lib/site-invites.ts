import { shortCode } from './ids'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import type { SiteInvite } from './types'

type InvitesFile = { invites: SiteInvite[] }

async function load(): Promise<SiteInvite[]> {
  return (await readJson<InvitesFile>(p.siteInvites(), { invites: [] })).invites
}

async function save(invites: SiteInvite[]): Promise<void> {
  await writeJsonAtomic(p.siteInvites(), { invites })
}

export function siteInviteUsable(invite: SiteInvite, now = Date.now()): boolean {
  return invite.expiresAt > now && invite.uses < invite.maxUses
}

/** Every site invite, newest first. Callers must be site admins — the codes are secrets. */
export async function listSiteInvites(): Promise<SiteInvite[]> {
  return [...(await load())].sort(
    (a, b) => (b.createdAt ?? b.expiresAt) - (a.createdAt ?? a.expiresAt),
  )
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

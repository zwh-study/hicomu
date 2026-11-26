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
    if (!invite || invite.expiresAt <= now || invite.uses >= invite.maxUses) return false
    invite.uses += 1
    await save(invites)
    return true
  })
}

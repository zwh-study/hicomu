import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import { addMember, getCommunityById, getMembership } from './communities'
import { findUser } from './users'
import { shortCode } from './ids'
import { appendCommunityAudit, appendSiteAudit } from './audit'
import { joinPluginId as resolveJoinPluginId, loadCommunityManifest } from './plugins/host'
import type { Community, InviteCode, User } from './types'

type InvitesFile = { invites: InviteCode[] }

export interface JoinContext {
  community: Community
  user: User
  input: unknown
}

export type JoinDecision =
  | { action: 'allow'; consume?: () => Promise<void> }
  | { action: 'deny'; reason: string }
  | { action: 'pending'; reason: string }

export interface JoinPlugin {
  id: string
  evaluate(context: JoinContext): Promise<JoinDecision>
}

async function loadInvites(): Promise<InviteCode[]> {
  return (await readJson<InvitesFile>(p.communityInvites(), { invites: [] })).invites
}

async function saveInvites(invites: InviteCode[]): Promise<void> {
  await writeJsonAtomic(p.communityInvites(), { invites })
}

const inviteCodePlugin: JoinPlugin = {
  id: 'invite-code',
  async evaluate({ community, input }) {
    const code = typeof input === 'object' && input !== null ? (input as { code?: unknown }).code : undefined
    if (typeof code !== 'string' || !code.trim()) return { action: 'deny', reason: 'invalid_invite' }
    const invites = await loadInvites()
    const invite = invites.find((item) => item.code === code.trim().toUpperCase() && item.communityId === community.id)
    if (!invite || invite.expiresAt <= Date.now() || invite.uses >= invite.maxUses) {
      return { action: 'deny', reason: 'invalid_invite' }
    }
    return {
      action: 'allow',
      consume: async () => {
        await withLock(p.communityInvites(), async () => {
          const current = await loadInvites()
          const found = current.find((item) => item.code === invite.code && item.communityId === invite.communityId)
          if (!found || found.expiresAt <= Date.now() || found.uses >= found.maxUses) throw new Error('invalid_invite')
          found.uses += 1
          await saveInvites(current)
        })
      },
    }
  },
}

const joinPlugins: Record<string, JoinPlugin> = { 'invite-code': inviteCodePlugin }

export async function attemptJoin(input: {
  communityId: string
  username: string
  input: unknown
}): Promise<{ status: 'joined' | 'already' }> {
  const community = await getCommunityById(input.communityId)
  if (!community || community.hiddenAt) throw new Error('community_not_found')
  const existing = await getMembership(community.id, input.username)
  if (existing) throw new Error('already_member')
  const user = await findUser(input.username)
  if (!user) throw new Error('user_not_found')
  // Host owns "which plugin handles joining" (enabled install with a `join` surface).
  // This module only knows how to evaluate the plugins it has handlers for.
  const manifest = await loadCommunityManifest(community.id)
  const joinId = resolveJoinPluginId(manifest)
  // A join-surface plugin with no evaluator in this map surfaces as `no_join_plugin`.
  const plugin = joinPlugins[joinId]
  if (!plugin) throw new Error('no_join_plugin')
  const decision = await plugin.evaluate({ community, user, input: input.input })
  if (decision.action === 'deny') throw new Error(decision.reason)
  if (decision.action === 'pending') throw new Error('pending_not_supported')
  await decision.consume?.()
  await addMember(community.id, user.username, 'member')
  await appendCommunityAudit(community.id, {
    actor: user.username,
    action: 'member.join',
    targetType: 'user',
    targetId: user.username,
  })
  await appendSiteAudit({
    actor: user.username,
    action: 'community.join',
    targetType: 'community',
    targetId: community.id,
  })
  return { status: 'joined' }
}

export async function mintInvite(input: {
  communityId: string
  actor: string
  maxUses?: number
  ttlMs?: number
}): Promise<string> {
  const membership = await getMembership(input.communityId, input.actor)
  if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
    throw new Error('forbidden')
  }
  return withLock(p.communityInvites(), async () => {
    const invites = await loadInvites()
    const code = shortCode(8)
    invites.push({
      code,
      communityId: input.communityId,
      createdBy: input.actor,
      expiresAt: Date.now() + (input.ttlMs ?? 7 * 24 * 60 * 60 * 1000),
      maxUses: input.maxUses ?? 20,
      uses: 0,
    })
    await saveInvites(invites)
    await appendCommunityAudit(input.communityId, {
      actor: input.actor,
      action: 'invite.mint',
      targetType: 'invite',
      targetId: code,
    })
    return code
  })
}

export async function listInvites(communityId: string): Promise<InviteCode[]> {
  return (await loadInvites()).filter((invite) => invite.communityId === communityId)
}

/**
 * Which community an invite code belongs to, WITHOUT the caller identifying themselves
 * as a member of anything.
 *
 * This exists because the join card must be reachable from a page the visitor has no
 * access to yet: the code is the whole credential (design §6.1 — a link bearing a code
 * is a capability). It deliberately reveals only the community id, never the invite's
 * owner, uses, or expiry, so a wrong guess learns nothing beyond "no such code".
 *
 * Returns null for an unknown, expired, or exhausted code — the caller must treat all
 * three identically, or the difference becomes an oracle.
 */
export async function lookupInviteCommunity(code: string, now = Date.now()): Promise<string | null> {
  const wanted = code.trim().toUpperCase()
  if (!wanted) return null
  const invite = (await loadInvites()).find((item) => item.code === wanted)
  if (!invite) return null
  if (invite.expiresAt <= now || invite.uses >= invite.maxUses) return null
  return invite.communityId
}

export async function revokeInvite(input: { code: string; actor: string }): Promise<void> {
  const invites = await loadInvites()
  const invite = invites.find((item) => item.code === input.code)
  if (!invite) throw new Error('invalid_invite')
  const membership = await getMembership(invite.communityId, input.actor)
  if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
    throw new Error('forbidden')
  }
  await withLock(p.communityInvites(), async () => {
    const current = await loadInvites()
    await saveInvites(
      current.filter((item) => !(item.code === input.code && item.communityId === invite.communityId)),
    )
  })
  await appendCommunityAudit(invite.communityId, {
    actor: input.actor,
    action: 'invite.revoke',
    targetType: 'invite',
    targetId: input.code,
  })
}

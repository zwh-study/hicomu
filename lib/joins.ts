import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import { addMember, getCommunityById, getMembership } from './communities'
import { findUser } from './users'
import { id, shortCode } from './ids'
import { appendCommunityAudit, appendSiteAudit } from './audit'
import { joinPluginId as resolveJoinPluginId, loadCommunityManifest } from './plugins/host'
import type { Space, InviteCode, JoinRequest, User } from './types'

type InvitesFile = { invites: InviteCode[] }

export interface JoinContext {
  community: Space
  user: User
  input: unknown
}

export type JoinDecision =
  | { action: 'allow'; consume?: () => Promise<void> }
  | { action: 'deny'; reason: string }
  | { action: 'pending'; reason: string; commit?: () => Promise<void> }

export interface JoinPlugin {
  id: string
  evaluate(context: JoinContext): Promise<JoinDecision>
}

type JoinRequestsFile = { requests: JoinRequest[] }

/** Long enough for "why should I get in", short enough to render in one settings row. */
const MAX_REQUEST_MESSAGE = 300

async function loadJoinRequests(): Promise<JoinRequest[]> {
  return (await readJson<JoinRequestsFile>(p.joinRequests(), { requests: [] })).requests
}

async function saveJoinRequests(requests: JoinRequest[]): Promise<void> {
  await writeJsonAtomic(p.joinRequests(), { requests })
}

async function loadInvites(): Promise<InviteCode[]> {
  return (await readJson<InvitesFile>(p.spaceInvites(), { invites: [] })).invites
}

async function saveInvites(invites: InviteCode[]): Promise<void> {
  await writeJsonAtomic(p.spaceInvites(), { invites })
}

const inviteCodePlugin: JoinPlugin = {
  id: 'invite-code',
  async evaluate({ community, input }) {
    const code = typeof input === 'object' && input !== null ? (input as { code?: unknown }).code : undefined
    if (typeof code !== 'string' || !code.trim()) return { action: 'deny', reason: 'invalid_invite' }
    const invites = await loadInvites()
    const invite = invites.find((item) => item.code === code.trim().toUpperCase() && item.spaceId === community.id)
    if (!invite || invite.expiresAt <= Date.now() || invite.uses >= invite.maxUses) {
      return { action: 'deny', reason: 'invalid_invite' }
    }
    return {
      action: 'allow',
      consume: async () => {
        await withLock(p.spaceInvites(), async () => {
          const current = await loadInvites()
          const found = current.find((item) => item.code === invite.code && item.spaceId === invite.spaceId)
          if (!found || found.expiresAt <= Date.now() || found.uses >= found.maxUses) throw new Error('invalid_invite')
          found.uses += 1
          await saveInvites(current)
        })
      },
    }
  },
}

/**
 * Persist an application. One pending request per user per space: re-submitting while a
 * decision is outstanding updates nothing (the first note is the one admins read) so a
 * double click cannot spam the queue.
 */
async function submitJoinRequest(
  context: JoinContext,
  message: string,
): Promise<{ request: JoinRequest; created: boolean }> {
  return withLock(p.joinRequests(), async () => {
    const requests = await loadJoinRequests()
    const existing = requests.find(
      (item) =>
        item.spaceId === context.community.id &&
        item.username === context.user.username &&
        item.status === 'pending',
    )
    if (existing) return { request: existing, created: false }
    const request: JoinRequest = {
      id: id(),
      spaceId: context.community.id,
      username: context.user.username,
      message: message.trim().slice(0, MAX_REQUEST_MESSAGE),
      status: 'pending',
      createdAt: Date.now(),
      decidedAt: null,
      decidedBy: null,
    }
    requests.push(request)
    await saveJoinRequests(requests)
    return { request, created: true }
  })
}

const joinRequestPlugin: JoinPlugin = {
  id: 'join-request',
  async evaluate(context) {
    const raw =
      typeof context.input === 'object' && context.input !== null
        ? (context.input as { message?: unknown }).message
        : undefined
    const message = typeof raw === 'string' ? raw : ''
    return {
      action: 'pending',
      reason: 'request_submitted',
      commit: async () => {
        const { request, created } = await submitJoinRequest(context, message)
        if (!created) return
        await appendCommunityAudit(context.community.id, {
          actor: context.user.username,
          action: 'member.request',
          targetType: 'join-request',
          targetId: request.id,
        })
      },
    }
  },
}

const openJoinPlugin: JoinPlugin = {
  id: 'open-join',
  async evaluate() {
    return { action: 'allow' }
  },
}

const joinPlugins: Record<string, JoinPlugin> = {
  'invite-code': inviteCodePlugin,
  'join-request': joinRequestPlugin,
  'open-join': openJoinPlugin,
}

/** The active join plugin, or null when the space has none (e.g. a malformed manifest). */
export async function joinPluginForSpace(spaceId: string): Promise<string | null> {
  try {
    return resolveJoinPluginId(await loadCommunityManifest(spaceId))
  } catch {
    return null
  }
}

export async function attemptJoin(input: {
  spaceId: string
  username: string
  input: unknown
}): Promise<{ status: 'joined' | 'pending' }> {
  const community = await getCommunityById(input.spaceId)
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
  if (decision.action === 'pending') {
    // The plugin only records its own request; no membership exists until an owner/admin
    // approves it (see `decideJoinRequest`).
    await decision.commit?.()
    return { status: 'pending' }
  }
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
  spaceId: string
  actor: string
  maxUses?: number
  ttlMs?: number
}): Promise<string> {
  const membership = await getMembership(input.spaceId, input.actor)
  if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
    throw new Error('forbidden')
  }
  return withLock(p.spaceInvites(), async () => {
    const invites = await loadInvites()
    const code = shortCode(8)
    invites.push({
      code,
      spaceId: input.spaceId,
      createdBy: input.actor,
      expiresAt: Date.now() + (input.ttlMs ?? 7 * 24 * 60 * 60 * 1000),
      maxUses: input.maxUses ?? 20,
      uses: 0,
    })
    await saveInvites(invites)
    await appendCommunityAudit(input.spaceId, {
      actor: input.actor,
      action: 'invite.mint',
      targetType: 'invite',
      targetId: code,
    })
    return code
  })
}

export async function listInvites(spaceId: string): Promise<InviteCode[]> {
  return (await loadInvites()).filter((invite) => invite.spaceId === spaceId)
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
  return invite.spaceId
}

async function assertJoinManager(spaceId: string, actor: string): Promise<void> {
  const membership = await getMembership(spaceId, actor)
  if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
    throw new Error('forbidden')
  }
}

/** Pending applications first (oldest on top so the queue is fair), decided ones below. */
export async function listJoinRequests(spaceId: string): Promise<JoinRequest[]> {
  const requests = (await loadJoinRequests()).filter((item) => item.spaceId === spaceId)
  return requests.sort((a, b) => {
    if (a.status === 'pending' && b.status !== 'pending') return -1
    if (b.status === 'pending' && a.status !== 'pending') return 1
    return b.createdAt - a.createdAt
  })
}

/**
 * Approve or reject an application. Only owner/admin may decide; approving is the only
 * path that writes a membership, and it is written by the kernel (`addMember`) after the
 * decision is recorded — the same contract as every other join plugin.
 */
export async function decideJoinRequest(input: {
  spaceId: string
  requestId: string
  actor: string
  action: 'approve' | 'reject'
}): Promise<JoinRequest> {
  await assertJoinManager(input.spaceId, input.actor)
  const decided = await withLock(p.joinRequests(), async () => {
    const requests = await loadJoinRequests()
    const request = requests.find((item) => item.id === input.requestId && item.spaceId === input.spaceId)
    if (!request) throw new Error('request_not_found')
    if (request.status !== 'pending') throw new Error('request_decided')
    request.status = input.action === 'approve' ? 'approved' : 'rejected'
    request.decidedAt = Date.now()
    request.decidedBy = input.actor
    await saveJoinRequests(requests)
    return { ...request }
  })

  let joined = false
  if (input.action === 'approve') {
    // A user may have joined through another path while the request sat in the queue;
    // in that case the approval is still recorded, it just has no membership to add.
    if (!(await getMembership(input.spaceId, decided.username))) {
      try {
        await addMember(input.spaceId, decided.username, 'member')
        joined = true
      } catch (error) {
        if ((error as Error).message !== 'already_member') throw error
      }
    }
  }

  await appendCommunityAudit(input.spaceId, {
    actor: input.actor,
    action: input.action === 'approve' ? 'member.approve' : 'member.reject',
    targetType: 'user',
    targetId: decided.username,
    meta: { requestId: decided.id },
  })
  if (joined) {
    await appendSiteAudit({
      actor: decided.username,
      action: 'community.join',
      targetType: 'community',
      targetId: input.spaceId,
    })
  }
  return decided
}

export async function revokeInvite(input: { code: string; actor: string }): Promise<void> {
  const invites = await loadInvites()
  const invite = invites.find((item) => item.code === input.code)
  if (!invite) throw new Error('invalid_invite')
  const membership = await getMembership(invite.spaceId, input.actor)
  if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
    throw new Error('forbidden')
  }
  await withLock(p.spaceInvites(), async () => {
    const current = await loadInvites()
    await saveInvites(
      current.filter((item) => !(item.code === input.code && item.spaceId === invite.spaceId)),
    )
  })
  await appendCommunityAudit(invite.spaceId, {
    actor: input.actor,
    action: 'invite.revoke',
    targetType: 'invite',
    targetId: input.code,
  })
}

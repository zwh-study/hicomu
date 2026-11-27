import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { listInvites, mintInvite, revokeInvite } from '../../../../../lib/joins'

type Access = { ok: true } | { ok: false; status: 403 | 404 }

/**
 * Owner/admin gate for invite operations. `listInvites` takes no actor, so this route is
 * the only place that stops an ordinary member from reading (and then redeeming) every
 * invite code for the community.
 *
 * Non-members get 404 (not 403) so a private community's existence is not confirmed;
 * a member who is not owner/admin gets 403.
 */
async function inviteAccess(communityId: string, username: string): Promise<Access> {
  // A non-UUID id cannot name a community; check this before `getMembership`, which
  // throws `invalid_community_id` on malformed ids.
  const community = await getCommunityById(communityId)
  if (!community) return { ok: false, status: 404 }
  const membership = await getMembership(communityId, username)
  if (!membership) return { ok: false, status: 404 }
  if (membership.role !== 'owner' && membership.role !== 'admin') return { ok: false, status: 403 }
  return { ok: true }
}

function accessError(access: { status: 403 | 404 }): Response {
  return access.status === 404 ? apiError('not_found', '社区不存在', 404) : apiError('forbidden', '没有权限', 403)
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id } = await context.params
    const access = await inviteAccess(id, user.username)
    if (!access.ok) return accessError(access)
    return json({ invites: await listInvites(id) })
  } catch {
    return apiError('internal_error', '加载失败', 500)
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id } = await context.params
    const access = await inviteAccess(id, user.username)
    if (!access.ok) return accessError(access)
    const code = await mintInvite({ communityId: id, actor: user.username })
    return json({ code }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError('forbidden', '没有权限', 403)
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '生成邀请码失败', 500)
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id } = await context.params
    const access = await inviteAccess(id, user.username)
    if (!access.ok) return accessError(access)

    let body: { code?: string }
    try {
      const parsed = (await request.json()) as unknown
      if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
      body = parsed as typeof body
    } catch {
      return apiError('invalid_input', '请求格式错误', 400)
    }
    if (!body.code) return apiError('invalid_input', '缺少邀请码', 400)

    // Only allow revoking a code that belongs to this community; a code from elsewhere
    // is reported as "not found" rather than confirming its existence.
    const owned = (await listInvites(id)).some((invite) => invite.code === body.code)
    if (!owned) return apiError('not_found', '邀请码不存在', 404)

    await revokeInvite({ code: body.code, actor: user.username })
    return json({ ok: true })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError('forbidden', '没有权限', 403)
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '撤销失败', 500)
  }
}

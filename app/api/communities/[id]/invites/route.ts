import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { listInvites, mintInvite, revokeInvite } from '../../../../../lib/joins'

/**
 * Owner/admin gate for invite operations. `listInvites` takes no actor, so this route is
 * the only place that stops an ordinary member from reading (and then redeeming) every
 * invite code for the community.
 */
async function isCommunityAdmin(communityId: string, username: string): Promise<boolean> {
  const community = await getCommunityById(communityId)
  if (!community) return false
  const membership = await getMembership(communityId, username)
  return !!membership && (membership.role === 'owner' || membership.role === 'admin')
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUserFromRequest(request)
    const { id } = await context.params
    if (!(await isCommunityAdmin(id, user.username))) {
      const community = await getCommunityById(id)
      if (!community) return apiError('not_found', '社区不存在', 404)
      return apiError('forbidden', '没有权限', 403)
    }
    return json({ invites: await listInvites(id) })
  } catch (error) {
    if ((error as Error).message === 'unauthorized') return apiError('unauthorized', '未登录', 401)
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

  const { id } = await context.params

  try {
    const code = await mintInvite({ communityId: id, actor: user.username })
    return json({ code }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError('forbidden', '没有权限', 403)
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

  const { id } = await context.params

  let body: { code?: string }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }
  if (!body.code) return apiError('invalid_input', '缺少邀请码', 400)

  try {
    if (!(await isCommunityAdmin(id, user.username))) {
      const community = await getCommunityById(id)
      if (!community) return apiError('not_found', '社区不存在', 404)
      return apiError('forbidden', '没有权限', 403)
    }
    // Only allow revoking a code that belongs to this community; a code from elsewhere
    // is reported as "not found" rather than confirming its existence.
    const owned = (await listInvites(id)).some((invite) => invite.code === body.code)
    if (!owned) return apiError('not_found', '邀请码不存在', 404)
    await revokeInvite({ code: body.code, actor: user.username })
    return json({ ok: true })
  } catch (error) {
    if ((error as Error).message === 'forbidden') return apiError('forbidden', '没有权限', 403)
    return apiError('internal_error', '撤销失败', 500)
  }
}

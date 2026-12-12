import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { decideJoinRequest, listJoinRequests } from '../../../../../lib/joins'

type Access = { ok: true } | { ok: false; status: 403 | 404 }

/**
 * The application queue is owner/admin-only. Non-members get 404 (a private community's
 * existence stays hidden); a plain member gets 403.
 */
async function joinAdminAccess(spaceId: string, username: string): Promise<Access> {
  const community = await getCommunityById(spaceId)
  if (!community) return { ok: false, status: 404 }
  const membership = await getMembership(spaceId, username)
  if (!membership) return { ok: false, status: 404 }
  if (membership.role !== 'owner' && membership.role !== 'admin') return { ok: false, status: 403 }
  return { ok: true }
}

function accessError(access: { status: 403 | 404 }): Response {
  return access.status === 404
    ? apiError('not_found', '社区不存在', 404)
    : apiError('forbidden', '没有权限', 403)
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
    const access = await joinAdminAccess(id, user.username)
    if (!access.ok) return accessError(access)
    return json({ requests: await listJoinRequests(id) })
  } catch (error) {
    if ((error as Error).message === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '加载失败', 500)
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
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

  let body: { requestId?: unknown; action?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id } = await context.params
    const access = await joinAdminAccess(id, user.username)
    if (!access.ok) return accessError(access)
    if (typeof body.requestId !== 'string' || !body.requestId) {
      return apiError('invalid_input', '缺少申请', 400)
    }
    if (body.action !== 'approve' && body.action !== 'reject') {
      return apiError('invalid_input', '动作不合法', 400)
    }
    const decided = await decideJoinRequest({
      spaceId: id,
      requestId: body.requestId,
      actor: user.username,
      action: body.action,
    })
    return json({ request: decided })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError('forbidden', '没有权限', 403)
    if (code === 'request_not_found') return apiError('not_found', '申请不存在', 404)
    if (code === 'request_decided') return apiError(code, '这条申请已经处理过了', 409)
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '处理失败', 500)
  }
}

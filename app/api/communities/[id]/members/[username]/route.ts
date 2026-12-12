import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import {
  getCommunityById,
  getMembership,
  setMemberRole,
  transferOwnership,
} from '../../../../../../lib/communities'
import type { CommunityRole } from '../../../../../../lib/types'

export async function PATCH(request: Request, context: { params: Promise<{ id: string; username: string }> }) {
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

  let body: { role?: 'admin' | 'builder' | 'member'; transfer?: boolean }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id, username } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const actor = await getMembership(id, user.username)
    if (!actor) {
      if (community.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    if (actor.role !== 'owner' && actor.role !== 'admin') return apiError('forbidden', '没有权限', 403)

    if (body.transfer) {
      if (actor.role !== 'owner') return apiError('forbidden', '只有站长可以转让', 403)
      await transferOwnership(id, user.username, username)
    } else {
      if (!body.role || !['admin', 'builder', 'member'].includes(body.role)) {
        return apiError('invalid_input', '缺少角色', 400)
      }
      // An admin may not demote or promote the owner through the role path; only the
      // owner can hand over, and ownership never changes via `role`.
      const target = await getMembership(id, username)
      if (!target) return apiError('not_a_member', '不是成员', 404)
      if (target.role === 'owner') return apiError('cannot_change_owner', '不能修改站长', 409)
      await setMemberRole(id, username, body.role as Exclude<CommunityRole, 'owner'>)
    }
    return json({ ok: true })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'cannot_change_owner') return apiError(code, '不能修改站长', 409)
    if (code === 'not_a_member' || code === 'target_not_member') return apiError('not_a_member', '不是成员', 404)
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '修改失败', 500)
  }
}

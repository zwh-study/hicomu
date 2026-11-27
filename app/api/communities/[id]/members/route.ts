import { apiError, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership, loadMembers } from '../../../../../lib/communities'
import { findUser, publicUser } from '../../../../../lib/users'

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    if (!(await getMembership(id, user.username))) {
      if (community.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    const members = await loadMembers(id)
    const result = []
    for (const member of members) {
      const found = await findUser(member.username)
      if (found) result.push({ ...publicUser(found), role: member.role, joinedAt: member.joinedAt })
    }
    return json({ members: result })
  } catch (error) {
    if ((error as Error).message === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '加载失败', 500)
  }
}

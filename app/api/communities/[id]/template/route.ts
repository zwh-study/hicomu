import { apiError, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { exportCommunityTemplate } from '../../../../../lib/community-template'

/** Owner/admin download of the community's structure. No content ever leaves with it. */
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
    const membership = await getMembership(id, user.username)
    if (!membership) {
      return community.visibility === 'private'
        ? apiError('not_found', '社区不存在', 404)
        : apiError('not_a_member', '不是成员', 403)
    }
    if (membership.role !== 'owner' && membership.role !== 'admin') {
      return apiError('forbidden', '没有权限', 403)
    }
    const template = await exportCommunityTemplate(community)
    return json(template, {
      headers: {
        'content-disposition': `attachment; filename="hicomu-${community.slug}-template.json"`,
      },
    })
  } catch (error) {
    if ((error as Error).message === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '导出失败', 500)
  }
}

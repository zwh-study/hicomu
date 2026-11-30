import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../../lib/communities'
import { assertPluginEnabled } from '../../../../../../lib/plugins/host'
import { markQaSeen } from '../../../../../../lib/qa-social'

/** Mark the Q&A list as seen for this viewer (called after the list renders). */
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
  const community = await getCommunityById(id)
  if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
  const membership = await getMembership(id, user.username)
  if (!membership) {
    return community.visibility === 'private'
      ? apiError('not_found', '社区不存在', 404)
      : apiError('not_a_member', '不是成员', 403)
  }
  try {
    await assertPluginEnabled(id, 'qa')
  } catch {
    return apiError('plugin_disabled', '插件未启用', 404)
  }
  return json({ seenAt: await markQaSeen(id, user.username) })
}

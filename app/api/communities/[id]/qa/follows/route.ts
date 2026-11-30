import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../../lib/communities'
import { assertPluginEnabled } from '../../../../../../lib/plugins/host'
import { loadContent } from '../../../../../../lib/content'
import { canViewContent } from '../../../../../../lib/visibility'
import { setQuestionFollowed } from '../../../../../../lib/qa-social'

/** Follow/unfollow one question (personal; anonymous authorship is not involved). */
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
  let body: { questionId?: unknown; action?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }
  const questionId = typeof body.questionId === 'string' ? body.questionId : ''
  if (!questionId || (body.action !== 'follow' && body.action !== 'unfollow')) {
    return apiError('invalid_input', '请求格式错误', 400)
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
  const question = (await loadContent(id, 'qa')).find((item) => item.id === questionId && !item.parentId)
  if (!question || question.hiddenAt || !canViewContent(question, user)) {
    return apiError('not_found', '问题不存在', 404)
  }
  return json(
    await setQuestionFollowed({
      spaceId: id,
      questionId,
      username: user.username,
      following: body.action === 'follow',
    }),
  )
}

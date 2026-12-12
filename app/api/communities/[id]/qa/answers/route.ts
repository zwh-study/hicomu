import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../../lib/communities'
import { assertPluginEnabled } from '../../../../../../lib/plugins/host'
import { createQaAnswer } from '../../../../../../lib/qa'

/**
 * Answers need a parent question, which the generic content route deliberately does not
 * accept from the client. This route is the only writer of `parentId`.
 */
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

  let body: { questionId?: unknown; body?: unknown; anonymous?: unknown; media?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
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
    const plugin = await assertPluginEnabled(id, 'qa')
    if (typeof body.questionId !== 'string' || !body.questionId) {
      return apiError('invalid_input', '缺少问题', 400)
    }
    if (typeof body.body !== 'string' || !body.body.trim()) {
      return apiError('invalid_input', '回答不能为空', 400)
    }
    if (body.media !== undefined) {
      if (!Array.isArray(body.media) || body.media.some((entry) => typeof entry !== 'string')) {
        return apiError('invalid_media', '附件不合规', 400)
      }
      const mediaRe = /^\/api\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[a-f0-9-]+\.(png|jpg|webp|gif)$/i
      for (const entry of body.media) {
        const match = mediaRe.exec(entry)
        if (!match || match[1].toLowerCase() !== id.toLowerCase()) {
          return apiError('invalid_media', '附件不合规', 400)
        }
      }
    }
    const item = await createQaAnswer({
      community,
      plugin,
      author: user,
      questionId: body.questionId,
      body: body.body,
      anonymous: Boolean(body.anonymous),
      media: body.media as string[] | undefined,
    })
    return json({ item }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'question_not_found') return apiError('not_found', '问题不存在', 404)
    if (code === 'plugin_disabled') return apiError(code, '问答未启用', 404)
    if (code === 'empty_content' || code === 'content_too_long' || code === 'anonymous_not_supported' || code === 'invalid_media' || code === 'too_many_media') {
      return apiError(code, '回答不合规', 400)
    }
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '发布失败', 500)
  }
}

import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { attemptJoin } from '../../../../../lib/joins'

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

  let body: { code?: unknown; message?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const result = await attemptJoin({
      spaceId: id,
      username: user.username,
      input: {
        code: typeof body.code === 'string' ? body.code : '',
        message: typeof body.message === 'string' ? body.message : '',
      },
    })
    return json(result)
  } catch (error) {
    const code = (error as Error).message
    // `attemptJoin` returns the same `invalid_invite` whether a code is missing, expired,
    // or belongs to a different community — so this mapping never reveals that distinction.
    if (code === 'invalid_invite') return apiError(code, '邀请码无效', 403)
    if (code === 'already_member') return apiError(code, '已经是成员', 409)
    if (code === 'community_not_found') return apiError(code, '社区不存在', 404)
    if (code === 'no_join_plugin') return apiError(code, '该社区暂不支持加入', 409)
    return apiError('internal_error', '加入失败', 500)
  }
}

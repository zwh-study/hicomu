import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { getPrefs, updatePrefs, type PrefsPatch } from '../../../lib/prefs'

export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    return json({ prefs: await getPrefs(user.username) })
  } catch {
    return apiError('internal_error', '加载失败', 500)
  }
}

export async function PATCH(request: Request) {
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

  let patch: PrefsPatch
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    patch = parsed as PrefsPatch
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    return json({ prefs: await updatePrefs(user.username, patch) })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_prefs') return apiError(code, '偏好设置不合规', 400)
    if (code === 'prefs_too_large') return apiError(code, '偏好设置过大', 413)
    return apiError('internal_error', '保存失败', 500)
  }
}

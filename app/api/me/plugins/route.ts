import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { submitCommunityPlugin } from '../../../../lib/community-plugins'
import { appendCommunityAudit } from '../../../../lib/audit'

/**
 * Author submission endpoint. The caller must be a builder (or owner/admin) in the
 * community the plugin belongs to; lib/community-plugins checks that again after
 * resolving the existing record's origin community. Version review is site-level.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  const length = Number(request.headers.get('content-length') ?? '0')
  // 512KB of code + JSON escaping + the small fields around it.
  if (Number.isFinite(length) && length > 1536 * 1024) {
    return apiError('too_large', '代码太长', 413)
  }

  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  let body: Record<string, unknown>
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as Record<string, unknown>
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const result = await submitCommunityPlugin({
      actor: user.username,
      communityId: typeof body.communityId === 'string' ? body.communityId : '',
      ...(typeof body.pluginId === 'string' && body.pluginId ? { pluginId: body.pluginId } : {}),
      name: typeof body.name === 'string' ? body.name : '',
      description: typeof body.description === 'string' ? body.description : '',
      version: typeof body.version === 'string' ? body.version : '',
      icon: typeof body.icon === 'string' ? body.icon : '',
      permissions: body.permissions,
      code: typeof body.code === 'string' ? body.code : '',
    })
    await appendCommunityAudit(result.originSpaceId, {
      actor: user.username,
      action: 'plugin.submit',
      targetType: 'plugin',
      targetId: result.pluginId,
      meta: { version: result.version },
    })
    return json({ ok: true, pluginId: result.pluginId, version: result.version })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError(code, '你不是这个社区的共建或管理员', 403)
    if (code === 'unknown_plugin') return apiError(code, '插件不存在', 404)
    if (code === 'version_exists') return apiError(code, '这个版本号已经提交过', 409)
    if (code === 'version_pending') return apiError(code, '上一版还在审核中', 409)
    if (code === 'too_many_versions') return apiError(code, '版本太多了', 409)
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    if (code === 'empty_code') return apiError(code, '代码不能为空', 400)
    if (code === 'code_too_large') return apiError(code, '代码不能超过 512KB', 413)
    if (code === 'wrong_community') return apiError(code, '版本要提交到插件所属的社区', 400)
    if (code.startsWith('invalid_')) return apiError(code, '提交内容不完整或格式不对', 400)
    console.warn('[plugins] submit failed:', error)
    return apiError('internal_error', '提交失败', 500)
  }
}

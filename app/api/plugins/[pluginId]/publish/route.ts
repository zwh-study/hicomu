import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { submitPluginForSiteReview } from '../../../../../lib/community-plugins'
import { appendSiteAudit } from '../../../../../lib/audit'

/**
 * Submit an existing space/private plugin (or a newer local version of a public plugin)
 * to the site-wide Public Plugin Library for admin review.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ pluginId: string }> },
) {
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

  let body: { note?: unknown; autoApprove?: unknown } = {}
  try {
    const parsed = (await request.json().catch(() => ({}))) as unknown
    if (parsed && typeof parsed === 'object') body = parsed as typeof body
  } catch {
    body = {}
  }

  const { pluginId } = await context.params
  try {
    const result = await submitPluginForSiteReview({
      pluginId,
      actor: user.username,
      note: typeof body.note === 'string' ? body.note : undefined,
      autoApprove: body.autoApprove === true,
    })
    await appendSiteAudit({
      actor: user.username,
      action: result.status === 'approved' ? 'plugin.publish_direct' : 'plugin.submit_public',
      targetType: 'plugin',
      targetId: result.pluginId,
      meta: { version: result.version },
    })
    return json({ ok: true, ...result })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'unknown_plugin') return apiError(code, '插件不存在', 404)
    if (code === 'forbidden') return apiError(code, '只有作者或空间管理员可以投稿', 403)
    if (code === 'version_pending') return apiError(code, '已有版本正在审核中，请等待审核完成', 409)
    if (code === 'too_many_versions') return apiError(code, '版本数量已达上限', 409)
    if (code === 'empty_code') return apiError(code, '插件代码为空，无法投稿', 400)
    console.warn('[plugins/publish] failed:', error)
    return apiError('internal_error', '投稿失败，请稍后再试', 500)
  }
}

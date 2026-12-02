import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { isSiteAdmin } from '../../../lib/users'
import { activeAnnouncement, saveAnnouncement } from '../../../lib/announcement'

/** Public popup payload. Draft/disabled announcements never leave the server. */
export async function GET() {
  return json({ announcement: await activeAnnouncement() }, { headers: { 'Cache-Control': 'no-store' } })
}

/** Only a site admin may publish or edit the announcement. */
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
  if (!isSiteAdmin(user)) return apiError('forbidden', '没有权限', 403)

  let body: { title?: unknown; body?: unknown; enabled?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const announcement = await saveAnnouncement({
      actor: user.username,
      title: body.title,
      body: body.body,
      enabled: body.enabled,
    })
    return json({ announcement })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_title') return apiError('invalid_input', '标题不能为空或太长', 400)
    if (code === 'invalid_body') return apiError('invalid_input', '正文不能为空或太长', 400)
    return apiError('internal_error', '保存失败', 500)
  }
}

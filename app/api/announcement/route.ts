import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest, userFromRequest } from '../../../lib/session'
import { isSiteAdmin } from '../../../lib/users'
import { activeAnnouncement, saveAnnouncement } from '../../../lib/announcement'
import { SERVER_BOOT_ID } from '../../../lib/boot'

/** Only signed-in (registered) users see site announcements; guests get null. */
export async function GET(request: Request) {
  const user = await userFromRequest(request)
  if (!user) {
    return json(
      { announcement: null, bootId: SERVER_BOOT_ID },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }
  return json(
    { announcement: await activeAnnouncement(), bootId: SERVER_BOOT_ID },
    { headers: { 'Cache-Control': 'no-store' } },
  )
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

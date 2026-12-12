import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { isSiteAdmin, listSiteAdmins, setSiteRole } from '../../../../lib/users'

function publicAdmin(user: { username: string; displayName: string; siteRole: string }) {
  return { username: user.username, displayName: user.displayName, siteRole: user.siteRole }
}

/** The owner and any site admin may see who runs the site. */
export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }
  if (!isSiteAdmin(user)) return apiError('forbidden', '没有权限', 403)

  try {
    return json({ admins: (await listSiteAdmins()).map(publicAdmin) }, {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch {
    return apiError('internal_error', '加载失败', 500)
  }
}

/** Only the owner edits admins; admins cannot promote themselves or their peers. */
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
  if (user.siteRole !== 'owner') {
    return apiError('forbidden', '只有站长可以编辑管理员', 403)
  }

  let body: { username?: unknown; role?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (typeof body.username !== 'string' || !body.username.trim()) {
    return apiError('invalid_input', '缺少 HC号', 400)
  }
  if (body.role !== 'admin' && body.role !== 'user') {
    return apiError('invalid_input', '角色只能是 admin 或 user', 400)
  }

  try {
    const target = await setSiteRole({
      actor: user,
      username: body.username.trim(),
      role: body.role,
    })
    return json({ user: publicAdmin(target) })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError('forbidden', '只有站长可以编辑管理员', 403)
    if (code === 'user_not_found') return apiError('not_found', '找不到这个账号', 404)
    if (code === 'cannot_change_owner' || code === 'cannot_change_self') {
      return apiError('forbidden', '站长的角色不能在这里修改', 403)
    }
    return apiError('internal_error', '修改失败', 500)
  }
}

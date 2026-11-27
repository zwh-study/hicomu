import { createUser, publicUser } from '../../../../lib/users'
import { consumeSiteInvite } from '../../../../lib/site-invites'
import { apiError, assertSameOrigin } from '../../../../lib/http'
import { sessionCookie } from '../../../../lib/session'

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  let body: { username?: string; password?: string; displayName?: string; invite?: string }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (!body.username || !body.password || !body.invite) return apiError('invalid_input', '缺少字段', 400)

  // Consume the site invite BEFORE creating the user, and never read a `siteRole`
  // field from the body: signup can only ever produce a plain 'user' account.
  try {
    if (!(await consumeSiteInvite(body.invite))) return apiError('invalid_invite', '邀请码无效', 403)
    const user = await createUser({
      username: body.username,
      password: body.password,
      displayName: body.displayName ?? body.username,
      avatarColor: '#3b82f6',
    })
    return new Response(JSON.stringify({ user: publicUser(user) }), {
      status: 201,
      headers: { 'content-type': 'application/json', 'set-cookie': sessionCookie(user.username) },
    })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'username_taken') return apiError(code, '用户名已被占用', 409)
    if (code === 'invalid_username' || code === 'weak_password') return apiError(code, '用户名或密码不合规', 400)
    return apiError('internal_error', '注册失败', 500)
  }
}

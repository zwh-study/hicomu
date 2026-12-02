import {
  createUser,
  isIdentityAvailable,
  isValidPassword,
  isValidUsername,
  publicUser,
} from '../../../../lib/users'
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
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (
    typeof body.username !== 'string' ||
    typeof body.password !== 'string' ||
    typeof body.invite !== 'string' ||
    !body.username ||
    !body.password ||
    !body.invite
  ) {
    return apiError('invalid_input', '缺少字段', 400)
  }

  // `displayName` is optional but must be a string when present, checked BEFORE the
  // invite is consumed — a non-string would 500 after burning the single-use code.
  if (body.displayName !== undefined && typeof body.displayName !== 'string') {
    return apiError('invalid_input', '缺少字段', 400)
  }

  // Validate everything we can BEFORE consuming the single-use invite, so a bad
  // username/password or an already-taken name never burns the code.
  if (!isValidUsername(body.username) || !isValidPassword(body.password)) {
    return apiError('invalid_input', 'HC号或密码不合规', 400)
  }
  if (!(await isIdentityAvailable(body.username))) {
    return apiError('username_taken', 'HC号已被占用', 409)
  }
  // Empty 用户名 defaults to the HC号; the HC号 check above covers that case.
  const displayName = body.displayName?.trim().slice(0, 32) ?? ''
  if (displayName && !(await isIdentityAvailable(displayName))) {
    return apiError('display_name_taken', '用户名已被占用', 409)
  }

  // Consume the site invite BEFORE creating the user, and never read a `siteRole`
  // field from the body: signup can only ever produce a plain 'user' account.
  // A race that slips past the pre-check above still burns the invite — acceptable.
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
      headers: { 'content-type': 'application/json', 'set-cookie': sessionCookie(user.username, request) },
    })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'username_taken') return apiError(code, 'HC号已被占用', 409)
    if (code === 'display_name_taken') return apiError(code, '用户名已被占用', 409)
    if (code === 'invalid_username' || code === 'weak_password') return apiError(code, 'HC号或密码不合规', 400)
    return apiError('internal_error', '注册失败', 500)
  }
}

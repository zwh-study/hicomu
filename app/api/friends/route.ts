import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { addFriend, areFriends, listFriendUsernames } from '../../../lib/dm'
import { findUser } from '../../../lib/users'

/**
 * Private friends (私友). The relation lives in `dm-relations.json`, independent of any
 * community membership — the whole point is that leaving a community keeps it.
 * Adding requires a shared community (or an existing relation), the same rule as DM.
 */
export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  const friends = []
  for (const username of await listFriendUsernames(user.username)) {
    const found = await findUser(username)
    if (found) {
      friends.push({
        username: found.username,
        displayName: found.displayName,
        avatarColor: found.avatarColor,
      })
    }
  }
  return json({ friends })
}

export async function POST(request: Request) {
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

  let body: { username?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }
  if (typeof body.username !== 'string' || !body.username) {
    return apiError('invalid_input', '缺少联系人', 400)
  }
  if (body.username === user.username) return apiError('cannot_dm_self', '不能加自己', 400)

  try {
    await addFriend(user.username, body.username)
    return json({ ok: true, already: await areFriends(user.username, body.username) })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'cannot_dm_self') return apiError(code, '不能加自己', 400)
    if (code === 'dm_not_allowed') return apiError(code, '你们还没有共同社区，先加入同一个社区', 403)
    if (code === 'user_not_found') return apiError(code, '用户不存在', 404)
    return apiError('internal_error', '添加失败', 500)
  }
}

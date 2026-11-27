import { apiError, json } from '../../../../lib/http'
import { userFromRequest } from '../../../../lib/session'
import { publicUser } from '../../../../lib/users'

export async function GET(request: Request) {
  const user = await userFromRequest(request)
  if (!user) return apiError('unauthorized', '未登录', 401)
  return json({ user: publicUser(user) })
}

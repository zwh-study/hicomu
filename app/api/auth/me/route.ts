import { apiError, json } from '../../../../lib/http'
import { userFromRequest } from '../../../../lib/session'
import { publicUser } from '../../../../lib/users'

export async function GET(request: Request) {
  try {
    const user = await userFromRequest(request)
    if (!user) return apiError('unauthorized', '未登录', 401)
    return json({ user: publicUser(user) })
  } catch {
    return apiError('internal_error', '加载失败', 500)
  }
}

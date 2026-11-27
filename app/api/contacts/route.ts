import { apiError, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { listContacts } from '../../../lib/contacts'

export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    return json(await listContacts(user.username))
  } catch {
    return apiError('internal_error', '加载失败', 500)
  }
}

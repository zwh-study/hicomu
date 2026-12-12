import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import {
  listSiteInvitesForUser,
  mintUserMonthlyInvite,
  userMonthlyInviteState,
} from '../../../lib/site-invites'

/**
 * A regular account's own registration invites. Unlike `/api/site-invites` (admin-only
 * and global), this route only ever reads/writes codes created by the signed-in user.
 */
export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const now = Date.now()
    const [invites, state] = await Promise.all([
      listSiteInvitesForUser(user.username),
      userMonthlyInviteState(user.username, now),
    ])
    return json({ invites, state, now }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return apiError('internal_error', '加载失败', 500)
  }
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

  try {
    const now = Date.now()
    const invite = await mintUserMonthlyInvite({ username: user.username, now })
    const [invites, state] = await Promise.all([
      listSiteInvitesForUser(user.username),
      userMonthlyInviteState(user.username, now),
    ])
    return json({ invite, invites, state, now }, { status: 201 })
  } catch (error) {
    if ((error as Error).message === 'monthly_invite_limit') {
      return apiError('monthly_invite_limit', '本月 5 个邀请码已经领完，下个月再来吧', 409)
    }
    return apiError('internal_error', '生成邀请码失败', 500)
  }
}

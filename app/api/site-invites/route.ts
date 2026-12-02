import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { isSiteAdmin } from '../../../lib/users'
import { listSiteInvites, mintSiteInvite } from '../../../lib/site-invites'

const DAY = 24 * 60 * 60 * 1000

/**
 * Site-wide registration invites. The codes are secrets: only the owner and site admins
 * may read or create them, which is why there is no public GET.
 */
export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }
  if (!isSiteAdmin(user)) return apiError('forbidden', '没有权限', 403)

  try {
    return json({ invites: await listSiteInvites() }, { headers: { 'Cache-Control': 'no-store' } })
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
  if (!isSiteAdmin(user)) return apiError('forbidden', '没有权限', 403)

  let body: { maxUses?: unknown; ttlDays?: unknown } = {}
  try {
    const parsed = (await request.json()) as unknown
    if (parsed && typeof parsed === 'object') body = parsed as typeof body
  } catch {
    // Empty body: use the one-use, seven-day defaults.
  }

  const maxUses = body.maxUses === undefined ? 1 : Number(body.maxUses)
  const ttlDays = body.ttlDays === undefined ? 7 : Number(body.ttlDays)
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100) {
    return apiError('invalid_input', '使用次数需在 1 到 100 之间', 400)
  }
  if (!Number.isFinite(ttlDays) || ttlDays < 1 || ttlDays > 365) {
    return apiError('invalid_input', '有效期需在 1 到 365 天之间', 400)
  }

  try {
    const code = await mintSiteInvite({
      createdBy: user.username,
      maxUses,
      ttlMs: Math.round(ttlDays * DAY),
    })
    return json({ code, invites: await listSiteInvites() }, { status: 201 })
  } catch {
    return apiError('internal_error', '生成邀请码失败', 500)
  }
}

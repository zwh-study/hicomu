import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { isSiteAdmin } from '../../../../lib/users'
import { getCommunityById, updateSpace } from '../../../../lib/communities'
import { appendSiteAudit } from '../../../../lib/audit'

type DiscoveryAction = 'feature' | 'unfeature' | 'block' | 'unblock'
const ACTIONS = new Set<string>(['feature', 'unfeature', 'block', 'unblock'])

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
  if (!isSiteAdmin(user)) return apiError('forbidden', '只有站点管理员可以操作', 403)

  let body: { spaceId?: unknown; action?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (typeof body.spaceId !== 'string' || !body.spaceId || !ACTIONS.has(String(body.action))) {
    return apiError('invalid_input', '参数不正确', 400)
  }
  const action = body.action as DiscoveryAction

  const community = await getCommunityById(body.spaceId)
  if (!community || community.hiddenAt || community.visibility !== 'public') {
    return apiError('not_found', '公开社区不存在', 404)
  }

  const now = Date.now()
  const updated = await updateSpace(community.id, (target) => {
    if (target.kind !== 'community') return
    if (action === 'feature') target.featuredAt = now
    else if (action === 'unfeature') target.featuredAt = null
    else if (action === 'block') target.discoveryBlockedAt = now
    else if (action === 'unblock') target.discoveryBlockedAt = null
  })
  if (!updated) return apiError('not_found', '社区不存在', 404)

  await appendSiteAudit({
    actor: user.username,
    action: `discovery.${action}`,
    targetType: 'space',
    targetId: community.id,
  })

  return json({
    id: updated.id,
    featuredAt: updated.featuredAt ?? null,
    discoveryBlockedAt: updated.discoveryBlockedAt ?? null,
  })
}

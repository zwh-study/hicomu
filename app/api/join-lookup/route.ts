import { apiError, assertSameOrigin, json } from '@/lib/http'
import { requireUserFromRequest } from '@/lib/session'
import { lookupInviteCommunity } from '@/lib/joins'
import { getCommunityById } from '@/lib/communities'

/**
 * Resolve an invite code to the community it opens, so the join page can turn a bare
 * code into "you are joining THIS community".
 *
 * This is the one read that is allowed to answer without the caller being a member: the
 * code is the capability. It returns the community's id and display fields only —
 * never the invite's creator, remaining uses, or expiry, and never whether a code
 * exists but is spent (unknown, expired and exhausted all answer the same 404).
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    await requireUserFromRequest(request)
    const body = (await request.json()) as { code?: unknown }
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    if (!code) return apiError('invalid_input', '请输入邀请码', 400)

    const communityId = await lookupInviteCommunity(code)
    if (!communityId) return apiError('invalid_invite', '邀请码无效或已过期', 404)

    const community = await getCommunityById(communityId)
    if (!community || community.hiddenAt) return apiError('invalid_invite', '邀请码无效或已过期', 404)

    return json({
      community: {
        id: community.id,
        slug: community.slug,
        name: community.name,
        intro: community.intro,
        visibility: community.visibility,
        theme: community.theme,
      },
    })
  } catch {
    return apiError('internal_error', '查询失败', 500)
  }
}

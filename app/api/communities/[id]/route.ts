import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import {
  getCommunityById,
  getMembership,
  loadMembers,
  updateSpace,
} from '../../../../lib/communities'
import { isCommunityMediaUrl } from '../../../../lib/media-url'
import { communityAccess } from '../../../../lib/visibility'
import { loadCommunityManifest, saveCommunityManifest } from '../../../../lib/plugins/host'

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const membership = await getMembership(id, user.username)
    const access = communityAccess(user, community, membership)
    if (access === 'none') return apiError('not_found', '社区不存在', 404)
    const members = await loadMembers(id)
    return json({
      community,
      access,
      membership,
      memberCount: members.length,
      manifest: access === 'member' ? await loadCommunityManifest(id) : null,
    })
  } catch (error) {
    if ((error as Error).message === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '加载失败', 500)
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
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

  let body: {
    name?: string
    intro?: string
    primary?: string
    visibility?: string
    discoverable?: unknown
    avatarImage?: unknown
    homeStyle?: unknown
  }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id } = await context.params
    const found = await getCommunityById(id)
    if (!found || found.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const membership = await getMembership(id, user.username)
    if (!membership) {
      // A non-member must not be able to confirm a private community exists.
      if (found.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    if (membership.role !== 'owner' && membership.role !== 'admin' && membership.role !== 'builder') {
      return apiError('forbidden', '没有权限', 403)
    }
    if (
      body.avatarImage !== undefined &&
      body.avatarImage !== null &&
      (typeof body.avatarImage !== 'string' || !isCommunityMediaUrl(body.avatarImage, id))
    ) {
      return apiError('invalid_input', '社区头像不合规', 400)
    }

    const community = await updateSpace(id, (target) => {
      if (target.kind !== 'community') return
      if (typeof body.name === 'string') {
        const name = body.name.trim()
        if (name.length >= 2 && name.length <= 40) target.name = name
      }
      if (typeof body.intro === 'string') target.intro = body.intro.trim().slice(0, 300)
      if (typeof body.primary === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primary)) {
        target.theme = { ...target.theme, primary: body.primary }
      }
      if (
        body.visibility === 'private' ||
        body.visibility === 'unlisted' ||
        body.visibility === 'public'
      ) {
        target.visibility = body.visibility
        if (target.visibility !== 'public') target.discoverable = false
      }
      if (typeof body.discoverable === 'boolean') {
        target.discoverable = target.visibility === 'public' ? body.discoverable : false
      }
      if (body.avatarImage === null) target.avatarImage = null
      else if (typeof body.avatarImage === 'string') target.avatarImage = body.avatarImage
      if (body.homeStyle === 'standard' || body.homeStyle === 'hc') target.homeStyle = body.homeStyle
    })
    if (!community) return apiError('not_found', '社区不存在', 404)

    const manifest = await loadCommunityManifest(id)
    manifest.theme = community.theme
    manifest.visibility = community.visibility
    await saveCommunityManifest(id, manifest)
    return json({ community })
  } catch (error) {
    if ((error as Error).message === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '保存失败', 500)
  }
}

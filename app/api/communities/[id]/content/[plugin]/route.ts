import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../../lib/communities'
import { assertPluginEnabled } from '../../../../../../lib/plugins/host'
import { createContent, listContentView } from '../../../../../../lib/content'
import type { Community } from '../../../../../../lib/types'

/**
 * Non-members see a private community as non-existent (404) but a non-private one as
 * merely not-a-member (403), matching the existing invite routes.
 */
function nonMemberError(community: Community): Response {
  return community.visibility === 'private'
    ? apiError('not_found', '社区不存在', 404)
    : apiError('not_a_member', '不是成员', 403)
}

export async function GET(request: Request, context: { params: Promise<{ id: string; plugin: string }> }) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id, plugin } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const membership = await getMembership(id, user.username)
    if (!membership) return nonMemberError(community)
    await assertPluginEnabled(id, plugin)
    const url = new URL(request.url)
    const before = url.searchParams.get('before')
    const parsedBefore = before ? Number(before) : undefined
    const items = await listContentView({
      community,
      pluginId: plugin,
      viewer: user,
      membership,
      before: parsedBefore !== undefined && Number.isFinite(parsedBefore) ? parsedBefore : undefined,
    })
    return json({ items })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'plugin_disabled') return apiError(code, '插件未启用', 404)
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '读取失败', 500)
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string; plugin: string }> }) {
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

  let body: { body?: string; anonymous?: boolean; visibility?: 'members' | 'public'; media?: string[] }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id, plugin } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const membership = await getMembership(id, user.username)
    if (!membership) return nonMemberError(community)
    const manifest = await assertPluginEnabled(id, plugin)
    if (typeof body.body !== 'string' || !body.body.trim()) return apiError('invalid_input', '内容为空', 400)
    const item = await createContent({
      community,
      plugin: manifest,
      author: user,
      body: body.body,
      media: body.media ?? [],
      anonymous: Boolean(body.anonymous),
      visibility: body.visibility === 'public' ? 'public' : 'members',
    })
    return json({ item }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'plugin_disabled') return apiError(code, '插件未启用', 404)
    if (
      code === 'empty_content' ||
      code === 'content_too_long' ||
      code === 'too_many_media' ||
      code === 'invalid_media' ||
      code === 'anonymous_not_supported'
    ) {
      return apiError(code, '发布内容不合规', 400)
    }
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '发布失败', 500)
  }
}

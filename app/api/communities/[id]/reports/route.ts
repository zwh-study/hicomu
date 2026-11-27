import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { createReport, getReportById, listReports, resolveReport } from '../../../../../lib/reports'
import { assertPluginEnabled } from '../../../../../lib/plugins/host'
import { loadContent } from '../../../../../lib/content'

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
    if (!membership) {
      if (community.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    if (membership.role !== 'owner' && membership.role !== 'admin') {
      return apiError('forbidden', '没有权限', 403)
    }
    return json({ reports: await listReports(id) })
  } catch (error) {
    if ((error as Error).message === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '加载失败', 500)
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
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

  let body: { pluginId?: string; contentId?: string; reason?: string }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    if (!(await getMembership(id, user.username))) {
      if (community.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    if (
      typeof body.pluginId !== 'string' ||
      typeof body.contentId !== 'string' ||
      typeof body.reason !== 'string' ||
      !body.pluginId ||
      !body.contentId ||
      !body.reason.trim()
    ) {
      return apiError('invalid_input', '缺少字段', 400)
    }
    // The report must point at something that actually exists in this community, or the
    // moderation queue fills with reports nobody can act on.
    await assertPluginEnabled(id, body.pluginId)
    if (!(await loadContent(id, body.pluginId)).some((item) => item.id === body.contentId)) {
      return apiError('content_not_found', '内容不存在', 404)
    }
    const report = await createReport({
      communityId: id,
      pluginId: body.pluginId,
      contentId: body.contentId,
      reporter: user.username,
      reason: body.reason,
    })
    return json({ report }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'plugin_disabled') return apiError('not_found', '插件未启用', 404)
    if (code === 'community_not_found' || code === 'invalid_community_id') {
      return apiError('not_found', '社区不存在', 404)
    }
    if (code.startsWith('invalid_')) return apiError('invalid_input', '缺少字段', 400)
    return apiError('internal_error', '举报失败', 500)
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

  let body: { reportId?: string }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    const membership = await getMembership(id, user.username)
    if (!membership) {
      if (community.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    if (membership.role !== 'owner' && membership.role !== 'admin') {
      return apiError('forbidden', '没有权限', 403)
    }
    if (typeof body.reportId !== 'string' || !body.reportId) return apiError('invalid_input', '缺少举报 id', 400)
    // Only resolve reports that belong to this community — a report id from elsewhere is
    // reported as missing rather than letting this route touch it. `getReportById` scans
    // uncapped, so reports older than the list page stay resolvable.
    if (!(await getReportById(id, body.reportId))) return apiError('not_found', '举报不存在', 404)
    await resolveReport(body.reportId, user.username)
    return json({ ok: true })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'report_not_found') return apiError('not_found', '举报不存在', 404)
    if (code === 'invalid_community_id') return apiError('not_found', '社区不存在', 404)
    return apiError('internal_error', '处理失败', 500)
  }
}

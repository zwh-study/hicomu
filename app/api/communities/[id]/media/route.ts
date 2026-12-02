import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { saveMedia } from '../../../../../lib/media'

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

  try {
    const { id } = await context.params
    const community = await getCommunityById(id)
    if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
    if (!(await getMembership(id, user.username))) {
      if (community.visibility === 'private') return apiError('not_found', '社区不存在', 404)
      return apiError('not_a_member', '不是成员', 403)
    }
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return apiError('invalid_input', '请求格式错误', 400)
    }
    const file = form.get('file')
    if (!(file instanceof File)) return apiError('invalid_input', '缺少文件', 400)
    const saved = await saveMedia({
      spaceId: id,
      uploader: user.username,
      bytes: Buffer.from(await file.arrayBuffer()),
      mime: file.type,
    })
    return json(saved, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'unsupported_media' || code === 'media_too_large') return apiError(code, '文件类型不支持或过大', 400)
    if (code === 'community_quota') return apiError(code, '社区空间不足', 507)
    if (code === 'unknown_community' || code === 'invalid_community_id') {
      return apiError('not_found', '社区不存在', 404)
    }
    return apiError('internal_error', '上传失败', 500)
  }
}

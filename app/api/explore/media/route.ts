import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { isSiteAdmin } from '../../../../lib/users'
import { ensureExploreSpace } from '../../../../lib/communities'
import { saveMedia } from '../../../../lib/media'

/** Site owner/admin upload for explore's image/music modules. */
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

  try {
    const space = await ensureExploreSpace()
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return apiError('invalid_input', '请求格式错误', 400)
    }
    const file = form.get('file')
    if (!(file instanceof File)) return apiError('invalid_input', '缺少文件', 400)
    const saved = await saveMedia({
      spaceId: space.id,
      uploader: user.username,
      bytes: Buffer.from(await file.arrayBuffer()),
      mime: file.type,
    })
    return json(saved, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'unsupported_media' || code === 'media_too_large') {
      return apiError(code, '文件类型不支持或过大', 400)
    }
    if (code === 'community_quota') return apiError(code, '空间不足', 507)
    if (code === 'unknown_community' || code === 'invalid_community_id') {
      return apiError('not_found', '探索页不存在', 404)
    }
    return apiError('internal_error', '上传失败', 500)
  }
}

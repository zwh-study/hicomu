import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { listThreads } from '../../../../lib/dm'
import { saveDMMedia } from '../../../../lib/media'

/**
 * Upload one image for a DM thread.
 *
 * Unlike community media, there is no community to gate on: the viewer must be one of
 * the thread's two participants. The thread must already exist — the new-chat flow opens
 * it first, so the composer always has somewhere to attach media.
 */
export async function POST(request: Request, context: { params: Promise<{ threadId: string }> }) {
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
    const { threadId } = await context.params
    const thread = (await listThreads(user.username)).find((item) => item.id === threadId)
    if (!thread) return apiError('forbidden', '无权上传', 403)

    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return apiError('invalid_input', '请求格式错误', 400)
    }
    const file = form.get('file')
    if (!(file instanceof File)) return apiError('invalid_input', '缺少文件', 400)

    const saved = await saveDMMedia({
      threadId,
      bytes: Buffer.from(await file.arrayBuffer()),
      mime: file.type,
    })
    return json(saved, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'unsupported_media' || code === 'media_too_large') return apiError(code, '图片不合规', 400)
    if (code === 'media_quota') return apiError(code, '会话空间不足', 507)
    if (code === 'not_found') return apiError(code, '会话不存在', 404)
    return apiError('internal_error', '上传失败', 500)
  }
}

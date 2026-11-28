import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { saveAvatar } from '../../../lib/media'
import { updateProfile } from '../../../lib/users'

/**
 * Upload the signed-in user's avatar. The file is compressed on the client; the server
 * sniffs the bytes and stores it under `data/avatars/`. The returned URL is written onto
 * the user immediately, so every surface that reads `PublicUser.avatarImage` follows.
 */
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
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return apiError('invalid_input', '请求格式错误', 400)
    }
    const file = form.get('file')
    if (!(file instanceof File)) return apiError('invalid_input', '缺少文件', 400)

    const saved = await saveAvatar({
      bytes: Buffer.from(await file.arrayBuffer()),
      mime: file.type,
    })
    await updateProfile(user.username, { avatarImage: saved.url })
    return json({ url: saved.url }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'unsupported_media' || code === 'media_too_large') {
      return apiError(code, '图片不合规', 400)
    }
    if (code === 'avatar_quota') return apiError(code, '头像空间不足', 507)
    return apiError('internal_error', '上传失败', 500)
  }
}

/** Remove the image; the colour + initial fallback takes over everywhere. */
export async function DELETE(request: Request) {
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
    await updateProfile(user.username, { avatarImage: null })
    return json({ ok: true })
  } catch {
    return apiError('internal_error', '保存失败', 500)
  }
}

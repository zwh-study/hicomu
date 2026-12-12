import { apiError, assertSameOrigin, json } from '../../../lib/http'
import { requireUserFromRequest } from '../../../lib/session'
import { createCommunity, listCommunitiesForUser } from '../../../lib/communities'
import { parseTemplate, type Template } from '../../../lib/templates'

export async function GET(request: Request) {
  try {
    const user = await requireUserFromRequest(request)
    return json({ communities: await listCommunitiesForUser(user.username) })
  } catch (error) {
    if ((error as Error).message === 'unauthorized') return apiError('unauthorized', '未登录', 401)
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

  let body: {
    name?: string
    slug?: string
    intro?: string
    visibility?: string
    discoverable?: unknown
    templateId?: string
    template?: unknown
  }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (typeof body.name !== 'string' || !body.name || !body.slug) {
    return apiError('invalid_input', '缺少字段', 400)
  }
  if (typeof body.slug !== 'string') return apiError('invalid_input', '缺少字段', 400)

  // An imported template is validated before anything is written: unknown plugins or a
  // malformed theme fail the whole creation rather than producing a half-built community.
  let template: Template | undefined
  if (body.template !== undefined) {
    try {
      template = parseTemplate(body.template)
    } catch (error) {
      const code = (error as Error).message
      if (code === 'template_too_large') return apiError(code, '模板文件过大', 413)
      return apiError('invalid_template', '模板格式不正确', 400)
    }
  }

  try {
    const community = await createCommunity({
      owner: user.username,
      name: body.name,
      slug: body.slug,
      intro: body.intro,
      visibility:
        body.visibility === 'public'
          ? 'public'
          : body.visibility === 'unlisted'
            ? 'unlisted'
            : 'private',
      ...(typeof body.discoverable === 'boolean' ? { discoverable: body.discoverable } : {}),
      templateId: typeof body.templateId === 'string' ? body.templateId : undefined,
      template,
    })
    return json({ community }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'slug_taken') return apiError(code, '社区地址已被占用', 409)
    if (code === 'invalid_slug' || code === 'invalid_name') return apiError(code, '社区地址或名称不合规', 400)
    return apiError('internal_error', '创建失败', 500)
  }
}

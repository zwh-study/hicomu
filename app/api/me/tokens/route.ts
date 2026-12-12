import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { createPat, listPats, revokePat } from '../../../../lib/pat'

export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }
  return json({ tokens: await listPats(user.username) })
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

  let body: { name?: unknown; expiresInDays?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const result = await createPat({
      username: user.username,
      name: typeof body.name === 'string' ? body.name : 'MCP 令牌',
      expiresInDays: typeof body.expiresInDays === 'number' ? body.expiresInDays : undefined,
    })
    return json({ ok: true, token: result.token, record: result.record }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_name') return apiError(code, '请输入令牌名称', 400)
    if (code === 'too_many_tokens') return apiError(code, '令牌数量已达上限（20个），请先吊销不用的', 409)
    return apiError('internal_error', '创建失败', 500)
  }
}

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

  const url = new URL(request.url)
  const id = url.searchParams.get('id') ?? ''
  if (!id) return apiError('invalid_input', '缺少令牌 ID', 400)
  const ok = await revokePat(user.username, id)
  if (!ok) return apiError('not_found', '找不到这个令牌', 404)
  return json({ ok: true })
}

import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { deployPluginToSpace } from '../../../../../../lib/plugin-deploy'
import type { PluginSurfaceKind } from '../../../../../../lib/community-plugin-shared'
import type { SpaceOverlayConfig } from '../../../../../../lib/types'

const VALID_SURFACES = new Set<PluginSurfaceKind>([
  'home-widget',
  'space-backdrop',
  'space-overlay',
  'page',
  'theme-skin',
])

export async function POST(
  request: Request,
  context: { params: Promise<{ spaceId: string }> },
) {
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

  let body: Record<string, unknown>
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as Record<string, unknown>
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const pluginId = typeof body.pluginId === 'string' ? body.pluginId.trim() : ''
  const surface =
    typeof body.surface === 'string' && VALID_SURFACES.has(body.surface as PluginSurfaceKind)
      ? (body.surface as PluginSurfaceKind)
      : 'home-widget'
  if (!pluginId) return apiError('invalid_input', '缺少 pluginId', 400)

  try {
    const { spaceId } = await context.params
    const result = await deployPluginToSpace({
      actor: user.username,
      spaceId,
      pluginId,
      surface,
      title: typeof body.title === 'string' ? body.title : undefined,
      config:
        typeof body.config === 'object' && body.config !== null && !Array.isArray(body.config)
          ? (body.config as Record<string, unknown>)
          : undefined,
      interactive: body.interactive === true,
      trigger:
        body.trigger === 'always' || body.trigger === 'hotkey' || body.trigger === 'button'
          ? (body.trigger as SpaceOverlayConfig['trigger'])
          : undefined,
      hotkey: typeof body.hotkey === 'string' ? body.hotkey : undefined,
      label: typeof body.label === 'string' ? body.label : undefined,
    })
    return json({ ok: true, ...result })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError(code, '没有这个空间的部署权限', 403)
    if (code === 'unknown_plugin') return apiError(code, '找不到这个插件', 404)
    if (code === 'invalid_portal') return apiError(code, '布局配置无效', 400)
    console.warn('[studio/deploy] failed:', error)
    return apiError('internal_error', '部署失败', 500)
  }
}

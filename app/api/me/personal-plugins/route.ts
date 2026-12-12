import { randomUUID } from 'node:crypto'
import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import {
  loadPersonalPlugins,
  resolvePersonalPluginRuntime,
  savePersonalPlugins,
} from '../../../../lib/personal-plugins'
import { defaultConfigFromSchema } from '../../../../lib/community-plugins'
import { sanitizeSpaceSkin } from '../../../../lib/portal-config'

export async function GET(request: Request) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }
  const config = await loadPersonalPlugins(user.username)
  return json(config)
}

/**
 * Mount or remove a personal shell extension (`shell-tab` in the main nav, or `shell-dock`
 * persistent floating widget across all pages).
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

  let body: {
    action?: unknown
    kind?: unknown
    pluginId?: unknown
    label?: unknown
    defaultHeight?: unknown
  }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const pluginId = typeof body.pluginId === 'string' ? body.pluginId.trim() : ''
  const kind = body.kind === 'tab' || body.kind === 'dock' || body.kind === 'skin' ? body.kind : null
  if (!pluginId || !kind) return apiError('invalid_input', '参数不完整', 400)

  const current = await loadPersonalPlugins(user.username)

  if (body.action === 'remove') {
    const next =
      kind === 'tab'
        ? { ...current, tabs: current.tabs.filter((t) => t.pluginId !== pluginId) }
        : kind === 'dock'
          ? { ...current, docks: current.docks.filter((d) => d.pluginId !== pluginId) }
          : {
              ...current,
              ...(pluginId === '*' || current.skin?.pluginId === pluginId ? { skin: undefined } : {}),
              ...(pluginId === '*' || current.backdrop?.pluginId === pluginId ? { backdrop: undefined } : {}),
            }
    await savePersonalPlugins(user.username, next)
    return json({ ok: true, ...next })
  }

  const rt = await resolvePersonalPluginRuntime(user.username, pluginId)
  if (!rt) return apiError('not_found', '找不到或无权使用这个插件', 404)

  if (kind === 'skin') {
    const isSkinCapable = rt.manifest.surfaces.some(
      (s) => s.type === 'theme-skin' || s.type === 'space-backdrop',
    )
    if (!isSkinCapable) {
      return apiError('invalid_surface', '该插件不是整页皮肤或动态背景插件，无法设为个人皮肤', 400)
    }
    const defaults = defaultConfigFromSchema(rt.manifest.configSchema)
    const sanitized = sanitizeSpaceSkin(defaults)
    const skin = { ...sanitized, pluginId }
    const hasBackdrop = rt.manifest.surfaces.some((s) => s.type === 'space-backdrop')
    const backdrop = hasBackdrop
      ? { pluginId, enabled: true, interactive: false }
      : current.backdrop?.pluginId === current.skin?.pluginId
        ? undefined
        : current.backdrop
    const saved = await savePersonalPlugins(user.username, {
      ...current,
      skin,
      ...(backdrop ? { backdrop } : { backdrop: undefined }),
    })
    return json({ ok: true, ...saved })
  }

  const label =
    typeof body.label === 'string' && body.label.trim()
      ? body.label.trim().slice(0, 16)
      : rt.manifest.name.slice(0, 16)

  if (kind === 'tab') {
    const exists = current.tabs.some((t) => t.pluginId === pluginId)
    const tabs = exists
      ? current.tabs.map((t) => (t.pluginId === pluginId ? { ...t, label, enabled: true } : t))
      : [...current.tabs, { id: randomUUID(), pluginId, label, enabled: true }]
    const saved = await savePersonalPlugins(user.username, { ...current, tabs })
    return json({ ok: true, ...saved })
  }

  const defaultHeight =
    typeof body.defaultHeight === 'number' && Number.isFinite(body.defaultHeight)
      ? Math.max(100, Math.min(480, Math.round(body.defaultHeight)))
      : 220
  const exists = current.docks.some((d) => d.pluginId === pluginId)
  const docks = exists
    ? current.docks.map((d) =>
        d.pluginId === pluginId ? { ...d, label, enabled: true, defaultHeight } : d,
      )
    : [...current.docks, { id: randomUUID(), pluginId, label, enabled: true, defaultHeight }]
  const saved = await savePersonalPlugins(user.username, { ...current, docks })
  return json({ ok: true, ...saved })
}

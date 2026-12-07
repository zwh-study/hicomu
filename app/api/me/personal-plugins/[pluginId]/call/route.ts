import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { ensureHomeForUser } from '../../../../../../lib/communities'
import { resolvePersonalPluginRuntime } from '../../../../../../lib/personal-plugins'
import { PluginCallError, runPluginCall } from '../../../../../../lib/plugin-api'

const WINDOW_MS = 60_000
const MAX_CALLS = 120
const buckets = new Map<string, { start: number; count: number }>()

function rateLimited(key: string): boolean {
  const now = Date.now()
  const bucket = buckets.get(key)
  if (!bucket || now - bucket.start > WINDOW_MS) {
    buckets.set(key, { start: now, count: 1 })
    return false
  }
  bucket.count += 1
  return bucket.count > MAX_CALLS
}

/**
 * Personal global plugin RPC bridge (`personalMode: true`).
 * All KV reads/writes go to `data/personal/<username>/plugin-data/<pluginId>.json`.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ pluginId: string }> },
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

  let body: { method?: unknown; params?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }
  if (typeof body.method !== 'string' || !body.method || body.method.length > 64) {
    return apiError('invalid_input', '接口名不对', 400)
  }
  const params =
    body.params === undefined
      ? {}
      : typeof body.params === 'object' && body.params !== null && !Array.isArray(body.params)
        ? (body.params as Record<string, unknown>)
        : null
  if (!params) return apiError('invalid_input', '参数不对', 400)

  const { pluginId } = await context.params
  const rt = await resolvePersonalPluginRuntime(user.username, pluginId)
  if (!rt) return apiError('not_found', '插件不存在', 404)

  if (rateLimited(`personal:${user.username}:${pluginId}`)) {
    return json(
      { ok: false, error: '接口调用太频繁，请稍后再试' },
      { status: 429, headers: { 'Retry-After': '60' } },
    )
  }

  const home = await ensureHomeForUser(user.username, user.displayName)
  try {
    const result = await runPluginCall({
      space: home,
      viewer: user,
      membership: null,
      manifest: rt.manifest,
      install: { id: rt.manifest.id, version: rt.manifest.version, enabled: true, config: {} },
      method: body.method,
      params,
      personalMode: true,
    })
    return json({ ok: true, result })
  } catch (error) {
    if (error instanceof PluginCallError) {
      return json({ ok: false, error: error.message }, { status: error.status })
    }
    console.warn('[personal-plugin-api] call failed:', error)
    return json({ ok: false, error: '接口调用失败' }, { status: 500 })
  }
}

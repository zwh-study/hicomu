import { apiError, assertSameOrigin, json } from '../../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../../../lib/communities'
import { getInstalledPlugin } from '../../../../../../../lib/plugins/host'
import { PluginCallError, runPluginCall } from '../../../../../../../lib/plugin-api'

/**
 * The community plugin's only door to site data.
 *
 * The iframe is opaque-origin and has no cookie or API access. Its host component
 * forwards one method per request; this route re-derives the space, viewer, membership,
 * install and manifest from the URL + session, then checks the manifest's permissions.
 * Nothing the plugin says can change whose data it is touching.
 */

const WINDOW_MS = 60_000
const MAX_CALLS = 120
const buckets = new Map<string, { start: number; count: number }>()

function rateLimited(key: string): boolean {
  const now = Date.now()
  const bucket = buckets.get(key)
  if (!bucket || now - bucket.start > WINDOW_MS) {
    buckets.set(key, { start: now, count: 1 })
    // Bound the map: a plugin that never stops calling must not grow it without limit.
    if (buckets.size > 2000) {
      for (const [entryKey, entry] of buckets) {
        if (now - entry.start > WINDOW_MS) buckets.delete(entryKey)
      }
    }
    return false
  }
  bucket.count += 1
  return bucket.count > MAX_CALLS
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; pluginId: string }> },
) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  const length = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(length) && length > 128 * 1024) {
    return apiError('too_large', '参数太大', 413)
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

  const { id, pluginId } = await context.params
  const community = await getCommunityById(id)
  if (!community || community.hiddenAt) return apiError('not_found', '社区不存在', 404)
  const membership = await getMembership(id, user.username)
  if (!membership) return apiError('not_found', '社区不存在', 404)

  const found = await getInstalledPlugin(id, pluginId, { enabledOnly: true })
  if (!found || found.plugin.kind !== 'community') {
    return apiError('not_found', '插件不存在', 404)
  }

  if (rateLimited(`${id}:${pluginId}:${user.username}`)) {
    return json(
      { ok: false, error: '接口调用太频繁，请稍后再试' },
      { status: 429, headers: { 'Retry-After': '60' } },
    )
  }

  try {
    const result = await runPluginCall({
      space: community,
      viewer: user,
      membership,
      manifest: found.plugin,
      install: found.install,
      method: body.method,
      params,
    })
    return json({ ok: true, result })
  } catch (error) {
    if (error instanceof PluginCallError) {
      return json({ ok: false, error: error.message }, { status: error.status })
    }
    console.warn('[plugin-api] call failed:', error)
    return json({ ok: false, error: '接口调用失败' }, { status: 500 })
  }
}

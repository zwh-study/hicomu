import { apiError, assertSameOrigin, json } from '../../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../../lib/session'
import { getHomeById, isHomePlugin } from '../../../../../../lib/homes'
import { homeAccess } from '../../../../../../lib/visibility'
import { isBlogCategory } from '../../../../../../lib/blog-categories'
import { isQACategory } from '../../../../../../lib/qa-categories'
import { assertPluginEnabled } from '../../../../../../lib/plugins/host'
import { createContent, listContentView } from '../../../../../../lib/content'
import { isCommunityMediaUrl } from '../../../../../../lib/media-url'

const PLUGIN_ID_RE = /^[a-z0-9-]{1,32}$/

/**
 * Home content. Reads are for anyone `homeAccess` admits; writes are owner-only. The
 * plugin whitelist is checked here as well as in settings so a hand-edited manifest
 * cannot turn a home into a second community surface.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string; plugin: string }> }) {
  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  try {
    const { id, plugin } = await context.params
    if (!PLUGIN_ID_RE.test(plugin) || !isHomePlugin(plugin)) {
      return apiError('not_found', '内容不存在', 404)
    }
    const home = await getHomeById(id)
    if (!home || home.hiddenAt) return apiError('not_found', '内容不存在', 404)
    if ((await homeAccess(home, user)) === 'none') return apiError('not_found', '内容不存在', 404)
    await assertPluginEnabled(id, plugin)

    const url = new URL(request.url)
    const before = url.searchParams.get('before')
    const parsedBefore = before ? Number(before) : undefined
    const items = await listContentView({
      community: home,
      pluginId: plugin,
      viewer: user,
      membership: null,
      before:
        parsedBefore !== undefined && Number.isFinite(parsedBefore) && parsedBefore >= 0
          ? parsedBefore
          : undefined,
    })
    return json({ items })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'plugin_disabled') return apiError(code, '插件未启用', 404)
    if (code === 'invalid_community_id') return apiError('not_found', '内容不存在', 404)
    return apiError('internal_error', '读取失败', 500)
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string; plugin: string }> }) {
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
    body?: string
    anonymous?: boolean
    visibility?: 'author' | 'members' | 'public'
    media?: string[]
    title?: string
    format?: 'plain' | 'markdown'
    category?: string
  }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  try {
    const { id, plugin } = await context.params
    if (!PLUGIN_ID_RE.test(plugin) || !isHomePlugin(plugin)) {
      return apiError('not_found', '内容不存在', 404)
    }
    const home = await getHomeById(id)
    // Only the owner writes at home; others get the same 404 as a missing space.
    if (!home || home.hiddenAt || home.ownerUsername !== user.username) {
      return apiError('not_found', '家不存在', 404)
    }
    const manifest = await assertPluginEnabled(id, plugin)
    if (typeof body.body !== 'string' || !body.body.trim()) {
      return apiError('invalid_input', '内容为空', 400)
    }
    if (body.media !== undefined) {
      if (!Array.isArray(body.media)) return apiError('invalid_media', '附件不合规', 400)
      for (const entry of body.media) {
        if (!isCommunityMediaUrl(entry, id)) return apiError('invalid_media', '附件不合规', 400)
      }
    }
    const item = await createContent({
      community: home,
      plugin: manifest,
      author: user,
      body: body.body,
      media: body.media ?? [],
      anonymous: Boolean(body.anonymous),
      visibility:
        body.visibility === 'public'
          ? 'public'
          : body.visibility === 'author'
            ? 'author'
            : 'members',
      title: typeof body.title === 'string' ? body.title : undefined,
      format: body.format === 'markdown' ? 'markdown' : undefined,
      ...(typeof body.category === 'string' ? { category: body.category } : {}),
    })
    return json({ item }, { status: 201 })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'forbidden') return apiError(code, '没有权限', 403)
    if (code === 'plugin_disabled') return apiError(code, '插件未启用', 404)
    if (
      code === 'empty_content' ||
      code === 'content_too_long' ||
      code === 'too_many_media' ||
      code === 'invalid_media' ||
      code === 'anonymous_not_supported' ||
      code === 'invalid_title' ||
      code === 'empty_title' ||
      code === 'title_too_long'
    ) {
      return apiError(code, '发布内容不合规', 400)
    }
    if (code === 'invalid_community_id') return apiError('not_found', '内容不存在', 404)
    return apiError('internal_error', '发布失败', 500)
  }
}

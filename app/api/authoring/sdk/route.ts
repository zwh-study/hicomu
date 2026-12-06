import { apiError, json } from '../../../../lib/http'
import { requireAuthorUser } from '../../../../lib/pat'
import { buildHiComuSdkGuide } from '../../../../lib/ai-plugin-gen'
import { listAvailablePluginLibs } from '../../../../lib/plugin-libs'
import {
  COMMUNITY_PLUGIN_ICONS,
  COMMUNITY_PLUGIN_PERMISSIONS,
  DEFAULT_EMBED_DOMAINS,
} from '../../../../lib/community-plugin-shared'

export async function GET(request: Request) {
  try {
    await requireAuthorUser(request)
  } catch {
    return apiError('unauthorized', '未登录或令牌无效', 401)
  }

  return json({
    sdkGuide: buildHiComuSdkGuide(),
    libs: await listAvailablePluginLibs(),
    defaultEmbedDomains: DEFAULT_EMBED_DOMAINS,
    icons: COMMUNITY_PLUGIN_ICONS,
    permissions: COMMUNITY_PLUGIN_PERMISSIONS,
    surfaces: ['home-widget', 'space-backdrop', 'space-overlay', 'page', 'theme-skin'],
  })
}

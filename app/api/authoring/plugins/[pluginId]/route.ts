import { apiError, json } from '../../../../../lib/http'
import { requireAuthorUser } from '../../../../../lib/pat'
import {
  canAuthorInSpace,
  effectivePublishTier,
  getCommunityPluginCode,
  getCommunityPluginRecord,
  latestSubmittedVersion,
} from '../../../../../lib/community-plugins'

export async function GET(
  request: Request,
  context: { params: Promise<{ pluginId: string }> },
) {
  let user
  try {
    user = await requireAuthorUser(request)
  } catch {
    return apiError('unauthorized', '未登录或令牌无效', 401)
  }

  const { pluginId } = await context.params
  const record = await getCommunityPluginRecord(pluginId)
  if (!record || record.delistedAt) return apiError('not_found', '插件不存在', 404)

  const auth = await canAuthorInSpace(record.originSpaceId, user.username)
  const isAuthor = record.authorUsername === user.username
  if (!isAuthor && !auth.ok) return apiError('forbidden', '没有权限读取这个插件', 403)

  const url = new URL(request.url)
  const version = url.searchParams.get('version') ?? latestSubmittedVersion(record)?.version ?? ''
  const code = version ? (await getCommunityPluginCode(record.id, version)) ?? '' : ''

  return json({
    plugin: {
      id: record.id,
      originSpaceId: record.originSpaceId,
      authorUsername: record.authorUsername,
      publishTier: effectivePublishTier(record),
      manifest: record.manifest,
      version,
      versions: [...record.versions].reverse().slice(0, 20),
      code,
    },
  })
}

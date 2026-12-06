import { apiError, json } from '../../../../lib/http'
import { requireAuthorUser } from '../../../../lib/pat'
import {
  ensureExploreSpace,
  ensureHomeForUser,
  getMembership,
  listCommunitiesForUser,
} from '../../../../lib/communities'
import { isSiteAdmin } from '../../../../lib/users'
import { loadCommunityManifest } from '../../../../lib/plugins/host'

export async function GET(request: Request) {
  let user
  try {
    user = await requireAuthorUser(request)
  } catch {
    return apiError('unauthorized', '未登录或令牌无效', 401)
  }

  const home = await ensureHomeForUser(user.username, user.displayName)
  const homeManifest = await loadCommunityManifest(home.id)

  const spaces = [
    {
      id: home.id,
      slug: home.slug,
      name: home.name,
      kind: home.kind,
      role: 'owner',
      url: `/h/${home.slug}`,
      installedPlugins: homeManifest.plugins.map((p) => ({
        id: p.id,
        version: p.version,
        enabled: p.enabled,
      })),
    },
  ]

  const communities = await listCommunitiesForUser(user.username)
  for (const community of communities) {
    const membership = await getMembership(community.id, user.username)
    if (!membership) continue
    if (membership.role !== 'owner' && membership.role !== 'admin' && membership.role !== 'builder') {
      continue
    }
    const manifest = await loadCommunityManifest(community.id)
    spaces.push({
      id: community.id,
      slug: community.slug,
      name: community.name,
      kind: community.kind,
      role: membership.role,
      url: `/c/${community.slug}`,
      installedPlugins: manifest.plugins.map((p) => ({
        id: p.id,
        version: p.version,
        enabled: p.enabled,
      })),
    })
  }

  if (isSiteAdmin(user)) {
    const explore = await ensureExploreSpace()
    const exploreManifest = await loadCommunityManifest(explore.id)
    spaces.push({
      id: explore.id,
      slug: explore.slug,
      name: explore.name,
      kind: explore.kind,
      role: 'admin',
      url: '/explore',
      installedPlugins: exploreManifest.plugins.map((p) => ({
        id: p.id,
        version: p.version,
        enabled: p.enabled,
      })),
    })
  }

  return json({ spaces })
}

import { requireUser } from '@/lib/session'
import { getMembership, listCommunitiesForUser } from '@/lib/communities'
import {
  currentApprovedVersion,
  listCommunityPluginsByAuthor,
} from '@/lib/community-plugins'
import { BackLink } from '@/components/BackLink'
import { PluginStudio, type PluginStudioCommunity, type PluginStudioRow } from '@/components/PluginStudio'

/**
 * The author's side of M4. Submission is open to community builders and above; review
 * lives in the site-management page, and the library lives in community settings.
 */
export default async function MyPluginsPage() {
  const user = await requireUser()

  const joined = await listCommunitiesForUser(user.username)
  const communities: PluginStudioCommunity[] = []
  for (const community of joined) {
    const membership = await getMembership(community.id, user.username)
    if (!membership) continue
    if (membership.role !== 'owner' && membership.role !== 'admin' && membership.role !== 'builder') {
      continue
    }
    communities.push({ id: community.id, name: community.name, role: membership.role })
  }

  const records = await listCommunityPluginsByAuthor(user.username)
  const plugins: PluginStudioRow[] = records.map((record) => ({
    id: record.id,
    name: record.manifest.name,
    description: record.manifest.description,
    icon: record.manifest.icon,
    permissions: record.manifest.permissions,
    originSpaceId: record.originSpaceId,
    approvedVersion: currentApprovedVersion(record)?.version ?? '',
    pendingVersion: record.versions.find((version) => version.status === 'pending')?.version ?? '',
    delisted: Boolean(record.delistedAt),
  }))

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me" label="我的" />
      </div>
      <h1 className="hc-page-title">插件开发</h1>
      <p className="hc-hint">
        写一份 HTML，提交给站点审核。通过后任何社区都能在设置里安装；数据按社区隔离。
      </p>
      <PluginStudio communities={communities} plugins={plugins} />
    </section>
  )
}

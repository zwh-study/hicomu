import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership, loadMembers } from '@/lib/communities'
import { listInvites, listJoinRequests } from '@/lib/joins'
import {
  getInstalledPluginStates,
  isJoinPlugin,
  joinPluginId,
  loadCommunityManifest,
  type InstalledPluginState,
} from '@/lib/plugins/host'
import { listReports } from '@/lib/reports'
import { officialPlugins } from '@/lib/plugins/registry'
import { effectivePreset, resolvePortalModules } from '@/lib/portal'
import { loadUsers } from '@/lib/users'
import { CommunitySettings } from '@/components/CommunitySettings'

/**
 * Space 管理后台. Owner/admin only — everyone else gets the same 404 as a bad slug, so
 * the page's existence (and the invite codes it loads) never leaks to a member.
 *
 * Invite codes are read here unconditionally because the gate above has already run. The
 * client component receives them only from this already-gated render.
 */
export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) notFound()

  // One users read, joined in memory — `findUser` per member would re-read users.json N times.
  const users = new Map((await loadUsers()).map((entry) => [entry.username, entry]))
  const members = (await loadMembers(community.id)).map((member) => ({
    ...member,
    displayName: users.get(member.username)?.displayName ?? member.username,
  }))

  // A plugin that was installed and later removed from the registry throws here; a
  // settings page must still render, so drop the orphans instead of 500ing.
  let plugins: InstalledPluginState[] = []
  try {
    plugins = await getInstalledPluginStates(community.id)
  } catch {
    plugins = []
  }
  const installedIds = new Set(plugins.map((state) => state.plugin.id))
  const availablePlugins = Object.values(officialPlugins).filter(
    (plugin) =>
      plugin.kind === 'official' &&
      !installedIds.has(plugin.id) &&
      !isJoinPlugin(plugin) &&
      !plugin.core,
  )

  const manifest = await loadCommunityManifest(community.id)

  // The active join plugin drives which join section the settings page shows. A manifest
  // with no usable join install renders the queue but no active mode; switching fixes it.
  let activeJoinPlugin = ''
  try {
    activeJoinPlugin = joinPluginId(manifest)
  } catch {
    activeJoinPlugin = ''
  }
  const portalPreset = effectivePreset(manifest)
  const portalModules = resolvePortalModules(manifest, []).map((module) => ({
    pluginId: module.plugin.id,
    name: module.plugin.name,
    mode: module.mode,
    limit: module.limit,
  }))
  const joinRequests = (await listJoinRequests(community.id)).map((request) => ({
    ...request,
    displayName: users.get(request.username)?.displayName ?? request.username,
  }))

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href={`/c/${community.slug}`}>
          ← {community.name}
        </Link>
      </div>
      <h1 className="hc-page-title">设置</h1>
      <CommunitySettings
        community={community}
        role={membership.role}
        inviteCodes={await listInvites(community.id)}
        joinPluginId={activeJoinPlugin}
        joinRequests={joinRequests}
        portalPreset={portalPreset}
        portalModules={portalModules}
        members={members}
        plugins={plugins}
        availablePlugins={availablePlugins}
        reports={await listReports(community.id)}
      />
    </section>
  )
}

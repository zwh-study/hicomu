import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership, loadMembers } from '@/lib/communities'
import { loadCommunityManifest } from '@/lib/plugins/host'
import { approvedCommunityPluginMap, listApprovedCommunityPlugins } from '@/lib/community-plugins'
import { moduleCatalogFor } from '@/lib/plugin-catalog'
import { loadPortalStreams, resolvePortalModules } from '@/lib/portal'
import { BackLink } from '@/components/BackLink'
import { PortalLayoutStudio } from '@/components/PortalLayoutStudio'
import { SpaceAppearance } from '@/components/SpaceAppearance'

/**
 * Owner/admin layout + theme studio. The studio renders the real modules as the editing
 * canvas; it auto-saves and refreshes the server slices after every change.
 */
export default async function CommunityLayoutPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) notFound()

  const manifest = await loadCommunityManifest(community.id)
  const [communityPlugins, approvedPlugins] = await Promise.all([
    approvedCommunityPluginMap(),
    listApprovedCommunityPlugins(),
  ])
  const members = await loadMembers(community.id)
  const modules = resolvePortalModules(manifest, [], 'community', communityPlugins)
  const streams = await loadPortalStreams({
    community,
    viewer: user,
    membership,
    modules,
  })
  const blogEnabled = manifest.plugins.some((install) => install.id === 'blog' && install.enabled)
  const basePath = `/c/${community.slug}`

  const modulePlugins = moduleCatalogFor('community', approvedPlugins)
  const installedIds = manifest.plugins.map((install) => install.id)
  const enabledIds = manifest.plugins
    .filter((install) => install.enabled)
    .map((install) => install.id)

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={`${basePath}/settings`} label="设置" />
      </div>
      <h1 className="hc-page-title">主页布局与主题</h1>
      <SpaceAppearance space={community} />
      <PortalLayoutStudio
        apiBase={`/api/communities/${community.id}`}
        kind="community"
        space={community}
        basePath={basePath}
        memberCount={members.length}
        blogEnabled={blogEnabled}
        initialModules={modules.map((module) => ({
          id: module.id,
          pluginId: module.plugin.id,
          mode: module.mode,
          ...(module.title ? { title: module.title } : {}),
          limit: module.limit,
          config: module.config,
        }))}
        initialPreset={manifest.portal?.preset}
        catalog={modulePlugins}
        installedIds={installedIds}
        enabledIds={enabledIds}
        streams={streams}
      />
    </section>
  )
}

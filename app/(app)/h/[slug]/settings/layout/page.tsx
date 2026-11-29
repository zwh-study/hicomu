import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getHomeBySlug } from '@/lib/communities'
import { homeAccess } from '@/lib/visibility'
import { loadCommunityManifest } from '@/lib/plugins/host'
import { officialPlugins } from '@/lib/plugins/registry'
import { HOME_PLUGIN_IDS } from '@/lib/homes'
import { loadPortalStreams, resolvePortalModules } from '@/lib/portal'
import { findUser } from '@/lib/users'
import { BackLink } from '@/components/BackLink'
import { PortalLayoutStudio } from '@/components/PortalLayoutStudio'
import { SpaceAppearance } from '@/components/SpaceAppearance'

/** Owner-only home layout/theme studio with the same rendered canvas and drag ordering. */
export default async function HomeLayoutPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const home = await getHomeBySlug(slug)
  if (!home || home.hiddenAt) notFound()
  if ((await homeAccess(home, user)) !== 'owner') notFound()

  const manifest = await loadCommunityManifest(home.id)
  const owner = await findUser(home.ownerUsername)
  const modules = resolvePortalModules(manifest, [], 'home')
  const streams = await loadPortalStreams({
    community: home,
    viewer: user,
    membership: null,
    modules,
  })
  const blogEnabled = manifest.plugins.some((install) => install.id === 'blog' && install.enabled)
  const basePath = `/h/${home.slug}`

  const catalog = HOME_PLUGIN_IDS.flatMap((pluginId) => {
    const plugin = officialPlugins[pluginId]
    return plugin ? [plugin] : []
  })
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
      <SpaceAppearance space={home} />
      <PortalLayoutStudio
        apiBase={`/api/homes/${home.id}`}
        kind="home"
        space={home}
        basePath={basePath}
        owner={owner}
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
        catalog={catalog}
        installedIds={installedIds}
        enabledIds={enabledIds}
        streams={streams}
      />
    </section>
  )
}

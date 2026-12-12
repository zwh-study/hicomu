import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getHomeBySlug, getHomeForUser } from '@/lib/communities'
import { homeAccess } from '@/lib/visibility'
import { loadCommunityManifest, loadCommunityPluginRuntime } from '@/lib/plugins/host'
import { BackLink } from '@/components/BackLink'
import CommunityPluginFrame from '@/components/CommunityPluginFrame'

/**
 * A custom plugin's standalone page inside a personal Home (`/h/<slug>/p/<pluginId>`).
 */
export default async function HomePluginPage({
  params,
}: {
  params: Promise<{ slug: string; pluginId: string }>
}) {
  const user = await requireUser()
  const { slug, pluginId } = await params
  const home = (await getHomeBySlug(slug)) ?? (await getHomeForUser(slug))
  if (!home || home.hiddenAt) notFound()
  const access = await homeAccess(home, user)
  if (access === 'none') notFound()

  const [runtime, manifest] = await Promise.all([
    loadCommunityPluginRuntime(home.id, pluginId),
    loadCommunityManifest(home.id),
  ])
  if (!runtime) notFound()
  const moduleConfig =
    manifest.portal?.modules?.find((m) => m.pluginId === pluginId)?.config ?? {}
  const mergedConfig = { ...runtime.install.config, ...moduleConfig }

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={`/h/${home.slug}`} label={home.name} />
      </div>
      <h1 className="hc-page-title">{runtime.plugin.name}</h1>
      <CommunityPluginFrame
        className="hc-plugin-frame"
        html={runtime.code}
        title={runtime.plugin.name}
        spaceId={home.id}
        spaceKind="home"
        pluginId={runtime.plugin.id}
        mode="page"
        libSources={runtime.libSources}
        embedDomains={runtime.plugin.embedDomains}
        permissions={runtime.plugin.permissions}
        instanceConfig={mergedConfig}
      />
    </section>
  )
}

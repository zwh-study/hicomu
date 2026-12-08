import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { resolvePersonalPluginRuntime } from '@/lib/personal-plugins'
import CommunityPluginFrame from '@/components/CommunityPluginFrame'

/** Personal global plugin page mounted via `shell-tab` (`/me/p/<pluginId>`). */
export default async function PersonalPluginPage({
  params,
}: {
  params: Promise<{ pluginId: string }>
}) {
  const [user, { pluginId }] = await Promise.all([requireUser(), params])
  const rt = await resolvePersonalPluginRuntime(user.username, pluginId)
  if (!rt) notFound()

  return (
    <section>
      <CommunityPluginFrame
        className="hc-plugin-frame"
        html={rt.code}
        title={rt.manifest.name}
        spaceId={`personal:${user.username}`}
        spaceKind="personal"
        pluginId={rt.manifest.id}
        mode="page"
        libSources={rt.libSources}
        embedDomains={rt.manifest.embedDomains}
        permissions={rt.manifest.permissions}
      />
    </section>
  )
}

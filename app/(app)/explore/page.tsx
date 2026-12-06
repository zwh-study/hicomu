import Link from 'next/link'
import type { CSSProperties } from 'react'
import { optionalUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { ensureExploreSpace } from '@/lib/communities'
import { loadCommunityManifest, loadSpacePluginRuntimes } from '@/lib/plugins/host'
import { spacePluginMap } from '@/lib/community-plugins'
import { resolvePortalModules, type PortalStream } from '@/lib/portal'
import { exploreStreamItems, listPublicExplore } from '@/lib/explore'
import { isSiteAdmin } from '@/lib/users'
import { PortalModules } from '@/components/PortalModules'
import type { SerializedPluginRuntime } from '@/components/SpacePluginLayers'

/**
 * 探索 is a memberless public Space with the same manifest/portal model as communities
 * and homes. The page head is fixed identity; everything below it is the ordered module
 * list that site admins arrange in `/explore/settings/layout`. The public feed is one
 * movable module, so it can sit anywhere or be removed entirely.
 */
export default async function ExplorePage() {
  const user = await optionalUser()
  const prefs = user ? await getPrefs(user.username) : null
  const enabled = !prefs || prefs.explore

  if (!enabled) {
    return (
      <section>
        <div className="hc-page-head">
          <h1 className="hc-page-title">探索</h1>
        </div>
        <p className="hc-hint">
          探索已关闭。可以在
          <Link className="hc-link" href="/me/settings">
            我的 → 设置
          </Link>
          重新打开。
        </p>
      </section>
    )
  }

  const space = await ensureExploreSpace()
  const [manifest, customPlugins] = await Promise.all([
    loadCommunityManifest(space.id),
    spacePluginMap(space.id, user?.username),
  ])
  const modules = resolvePortalModules(manifest, [], 'explore', customPlugins)
  const items = await listPublicExplore(20)

  const widgetIds = new Set(
    modules.filter((m) => m.mode === 'widget').map((m) => m.plugin.id),
  )
  const loadedRuntimes =
    widgetIds.size > 0 ? await loadSpacePluginRuntimes(space.id, widgetIds) : new Map()
  const pluginRuntimes: Record<string, SerializedPluginRuntime> = {}
  for (const [id, rt] of loadedRuntimes) {
    pluginRuntimes[id] = {
      pluginId: rt.plugin.id,
      name: rt.plugin.name,
      code: rt.code,
      libSources: rt.libSources,
      embedDomains: rt.plugin.embedDomains ?? [],
    }
  }
  // The explore feed renders with the same card/stream components as a community:
  // one Space model, one visual language. The adapter only bridges the data shapes.
  const streams: PortalStream[] = modules
    .filter((module) => module.mode === 'explore')
    .map((module) => ({
      moduleId: module.id,
      pluginId: 'explore',
      pluginName: module.title ?? '公开内容',
      route: '',
      items: exploreStreamItems(items).slice(0, module.limit),
    }))
  const themeStyle = {
    '--hc-primary': space.theme.primary,
    '--hc-radius': `${space.theme.radius}px`,
  } as CSSProperties

  return (
    <section style={themeStyle}>
      <div className="hc-page-head">
        <h1 className="hc-page-title">{space.name}</h1>
        {isSiteAdmin(user) ? (
          <Link className="hc-button" href="/explore/settings/layout">
            编辑
          </Link>
        ) : null}
      </div>
      {space.intro ? <p className="hc-hint">{space.intro}</p> : null}
      {!user ? (
        <p className="hc-hint">
          <Link className="hc-link" href="/login">
            登录
          </Link>
          或
          <Link className="hc-link" href="/register">
            注册
          </Link>
          后可以进入社区参与。
        </p>
      ) : null}
      <PortalModules
        space={space}
        modules={modules}
        streams={streams}
        basePath="/explore"
        blogEnabled={false}
        canWrite={false}
        pluginRuntimes={pluginRuntimes}
      />
    </section>
  )
}

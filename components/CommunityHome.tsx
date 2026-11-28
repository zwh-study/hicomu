import Link from 'next/link'
import type { Space, SpaceManifest, Membership, PluginManifest, Prefs } from '@/lib/types'
import { CommunityViewSettings } from './CommunityViewSettings'
import { Avatar } from './Avatar'
import { NavCounter } from './NavCounter'

// The pinned "社区大群" entry points at the built-in chat plugin; that plugin's own
// home-module surface is skipped below so the portal does not show it twice.
const GROUP_CHAT_PLUGIN_ID = 'chat'

function hasModuleSurface(plugin: PluginManifest): boolean {
  return plugin.surfaces.some((surface) => surface.type === 'home-module')
}

function routeOf(plugin: PluginManifest): string {
  const nav = plugin.surfaces.find((surface) => surface.type === 'nav')
  return nav && nav.type === 'nav' ? nav.route : plugin.id
}

/** Owner-configured order from `manifest.layout`; anything unlisted trails the rest. */
function layoutIndex(manifest: SpaceManifest, pluginId: string): number {
  const index = manifest.layout.indexOf(pluginId)
  return index === -1 ? Number.MAX_SAFE_INTEGER : index
}

/**
 * Portal home: atmosphere header, pinned group chat, then the owner-ordered modules.
 * Everything here is public-to-members structure only — no item content is rendered.
 */
export function CommunityHome({
  community,
  membership,
  memberCount,
  manifest,
  plugins,
  hiddenModules,
  prefs,
}: {
  community: Space
  membership: Membership
  memberCount: number
  manifest: SpaceManifest
  plugins: PluginManifest[]
  hiddenModules: string[]
  prefs: Prefs
}) {
  const modulePlugins = plugins.filter(
    (plugin) => plugin.id !== GROUP_CHAT_PLUGIN_ID && hasModuleSurface(plugin),
  )
  const ordered = [...modulePlugins].sort(
    (left, right) => layoutIndex(manifest, left.id) - layoutIndex(manifest, right.id),
  )
  const visible = ordered.filter((plugin) => !hiddenModules.includes(plugin.id))
  const hasGroupChat = plugins.some((plugin) => plugin.id === GROUP_CHAT_PLUGIN_ID)
  const isAdmin = membership.role === 'owner' || membership.role === 'admin'

  return (
    <div className="hc-community-home">
      <header
        className="hc-hero"
        style={{
          background: `linear-gradient(135deg, ${community.theme.primary}, ${community.theme.primary}99)`,
        }}
      >
        <span className="hc-hero-title">
          <Avatar
            name={community.name}
            color={community.theme.primary}
            image={community.avatarImage}
            size={48}
          />
          <h1>{community.name}</h1>
        </span>
        <p>{community.intro || '欢迎来到这个社区。'}</p>
        <span className="hc-member-count">{memberCount} 位成员</span>
      </header>

      {hasGroupChat ? (
        <Link className="hc-pinned" href={`/c/${community.slug}/chat`}>
          <span className="hc-pinned-icon" aria-hidden="true">
            #
          </span>
          <span className="hc-pinned-body">
            <span>社区大群</span>
            <span className="hc-pinned-sub">所有成员都在这里</span>
          </span>
          <span className="hc-pinned-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      ) : null}

      {visible.map((plugin) => (
        <Link key={plugin.id} className="hc-module" href={`/c/${community.slug}/${routeOf(plugin)}`}>
          <span className="hc-module-title">{plugin.name}</span>
          <span className="hc-module-desc">{plugin.description}</span>
          <span className="hc-module-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      ))}

      <CommunityViewSettings spaceId={community.id} plugins={ordered} initialPrefs={prefs} />

      {isAdmin ? (
        <Link className="hc-admin-link" href={`/c/${community.slug}/settings`}>
          管理后台 →
        </Link>
      ) : null}
    </div>
  )
}

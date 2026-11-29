import Link from 'next/link'
import type { Space, Membership, Prefs, PortalPreset } from '@/lib/types'
import type { PortalStream, PortalStreamItem, ResolvedPortalModule } from '@/lib/portal'
import { CommunityViewSettings } from './CommunityViewSettings'
import { Avatar } from './Avatar'
import { PortalCard } from './PortalCard'

// The pinned "社区大群" entry points at the built-in chat plugin; that plugin's own
// home-module surface is skipped so the portal does not show it twice.
const GROUP_CHAT_PLUGIN_ID = 'chat'

function routeOf(module: ResolvedPortalModule): string {
  const nav = module.plugin.surfaces.find((surface) => surface.type === 'nav')
  return nav && nav.type === 'nav' ? nav.route : module.plugin.id
}

function moduleHref(space: Space, module: ResolvedPortalModule): string {
  return `/c/${space.slug}/${routeOf(module)}`
}

function authorLabel(item: PortalStreamItem): string {
  if (item.anonymous) return item.mine ? '我（匿名）' : '匿名'
  return item.authorName ?? '匿名'
}

function QaShelf({ stream, community }: { stream: PortalStream; community: Space }) {
  if (stream.items.length === 0) return null
  return (
    <section className="hc-qa-shelf">
      <header className="hc-portal-section-head">
        <h2>问答 · 大家在问</h2>
        <Link className="hc-text-button" href={`/c/${community.slug}/${stream.route}`}>
          查看全部 →
        </Link>
      </header>
      <div className="hc-qa-shelf-list">
        {stream.items.map((item) => (
          <Link key={item.id} className="hc-qa-shelf-row" href={item.href}>
            <span className="hc-qa-chip hc-qa-chip-q" aria-hidden="true">
              问
            </span>
            <span className="hc-qa-shelf-main">
              <span className="hc-qa-shelf-title">{item.title ?? item.excerpt}</span>
              <span className="hc-qa-row-meta">
                {!item.anonymous ? (
                  <Avatar
                    name={item.authorName ?? '匿名'}
                    color={item.authorColor ?? '#64748b'}
                    image={item.authorImage}
                    size={16}
                  />
                ) : null}
                <span>{authorLabel(item)}</span>
                <span>{item.answerCount ?? 0} 个回答</span>
              </span>
            </span>
            <span className="hc-qa-row-chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function StreamSection({
  stream,
  community,
  layout,
}: {
  stream: PortalStream
  community: Space
  layout: 'list' | 'grid'
}) {
  if (stream.items.length === 0) return null
  return (
    <section className="hc-portal-section">
      <header className="hc-portal-section-head">
        <h2>{stream.pluginName}</h2>
        <Link className="hc-text-button" href={`/c/${community.slug}/${stream.route}`}>
          查看全部 →
        </Link>
      </header>
      <div className={layout === 'grid' ? 'hc-portal-grid' : 'hc-portal-list'}>
        {stream.items.map((item) => (
          <PortalCard key={item.id} item={item} community={community} compact={layout === 'list'} />
        ))}
      </div>
    </section>
  )
}

function EntryLinks({ community, modules }: { community: Space; modules: ResolvedPortalModule[] }) {
  if (modules.length === 0) return null
  return (
    <>
      {modules.map((module) => (
        <Link key={module.plugin.id} className="hc-module" href={moduleHref(community, module)}>
          <span className="hc-module-title">{module.plugin.name}</span>
          <span className="hc-module-desc">{module.plugin.description}</span>
          <span className="hc-module-arrow" aria-hidden="true">
            →
          </span>
        </Link>
      ))}
    </>
  )
}

/**
 * Community home. `preset` is a plugin-like presentation choice, not a fixed shell:
 * `entry` keeps the original module list; `stream`/`grid` render content; `hc` is an
 * HC-style blog stream (the form community #1 will use in M3).
 */
export function CommunityHome({
  community,
  membership,
  memberCount,
  preset,
  modules,
  allModules,
  streams,
  hasGroupChat,
  prefs,
}: {
  community: Space
  membership: Membership
  memberCount: number
  preset: PortalPreset
  modules: ResolvedPortalModule[]
  allModules: ResolvedPortalModule[]
  streams: PortalStream[]
  hasGroupChat: boolean
  prefs: Prefs
}) {
  const isAdmin = membership.role === 'owner' || membership.role === 'admin'
  const entryModules = modules.filter(
    (module) => module.mode === 'entry' && module.plugin.id !== GROUP_CHAT_PLUGIN_ID,
  )
  const streamModules = modules.filter(
    (module) => module.mode === 'stream' && module.plugin.id !== GROUP_CHAT_PLUGIN_ID,
  )
  const blogStream = streams.find((stream) => stream.pluginId === 'blog')
  const qaStream = streams.find((stream) => stream.pluginId === 'qa')
  const otherStreams = streamModules
    .filter((module) => module.plugin.id !== 'blog' && module.plugin.id !== 'qa')
    .map((module) => streams.find((stream) => stream.pluginId === module.plugin.id))
    .filter((stream): stream is PortalStream => Boolean(stream))
  const showHero = preset !== 'hc'

  return (
    <div className={`hc-community-home hc-home-${preset}`}>
      {showHero ? (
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
      ) : (
        <header className="hc-hc-top">
          <span className="hc-hc-brand">
            <Avatar
              name={community.name}
              color={community.theme.primary}
              image={community.avatarImage}
              size={32}
            />
            <span>
              <strong>{community.name}</strong>
              <em>博客</em>
            </span>
          </span>
          {blogStream ? (
            <Link className="hc-compose hc-hc-compose" href={`/c/${community.slug}/blog/new?from=home`}>
              <span className="hc-compose-icon" aria-hidden="true">
                ✏️
              </span>
              <span className="hc-compose-hint">写点什么吧？</span>
            </Link>
          ) : null}
        </header>
      )}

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

      <div className="hc-home-tools">
        {isAdmin ? (
          <Link className="hc-admin-link hc-home-admin" href={`/c/${community.slug}/settings`}>
            管理后台 →
          </Link>
        ) : null}
        <CommunityViewSettings
          spaceId={community.id}
          plugins={allModules.map((module) => module.plugin)}
          initialPrefs={prefs}
        />
      </div>

      {preset === 'entry' ? (
        <EntryLinks
          community={community}
          modules={modules.filter((module) => module.plugin.id !== GROUP_CHAT_PLUGIN_ID)}
        />
      ) : null}

      {preset === 'hc' ? (
        <>
          {blogStream ? (
            <section className="hc-portal-section hc-blog-stream">
              <header className="hc-portal-section-head">
                <h2>最新文章</h2>
                <Link className="hc-text-button" href={`/c/${community.slug}/blog`}>
                  查看全部 →
                </Link>
              </header>
              {blogStream.items.length > 0 ? (
                <div className="hc-feed-grid">
                  {blogStream.items.map((item) => (
                    <PortalCard key={item.id} item={item} community={community} />
                  ))}
                </div>
              ) : (
                <p className="hc-empty-line">还没有文章。</p>
              )}
            </section>
          ) : null}
          {qaStream ? <QaShelf stream={qaStream} community={community} /> : null}
          {otherStreams.map((stream) => (
            <StreamSection key={stream.pluginId} stream={stream} community={community} layout="list" />
          ))}
          <EntryLinks community={community} modules={entryModules} />
        </>
      ) : null}

      {preset === 'stream' ? (
        <>
          {streamModules.map((module) => {
            const stream = streams.find((entry) => entry.pluginId === module.plugin.id)
            if (!stream) return null
            return stream.pluginId === 'qa' ? (
              <QaShelf key={stream.pluginId} stream={stream} community={community} />
            ) : (
              <StreamSection key={stream.pluginId} stream={stream} community={community} layout="list" />
            )
          })}
          <EntryLinks community={community} modules={entryModules} />
        </>
      ) : null}

      {preset === 'grid' ? (
        <>
          {streamModules.map((module) => {
            const stream = streams.find((entry) => entry.pluginId === module.plugin.id)
            if (!stream) return null
            return stream.pluginId === 'qa' ? (
              <QaShelf key={stream.pluginId} stream={stream} community={community} />
            ) : (
              <StreamSection key={stream.pluginId} stream={stream} community={community} layout="grid" />
            )
          })}
          <EntryLinks community={community} modules={entryModules} />
        </>
      ) : null}
    </div>
  )
}

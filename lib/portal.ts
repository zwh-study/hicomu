import { blogExcerpt, listBlogPosts } from './blog'
import { listContentView } from './content'
import { listQaQuestions } from './qa'
import { isCommunityMediaUrl } from './media-url'
import { p } from './paths'
import { withLock } from './store'
import { appendCommunityAudit } from './audit'
import { loadCommunityManifest, saveCommunityManifest } from './plugins/host'
import { loadUsers } from './users'
import { MAX_PORTAL_LIMIT, layoutFromPortal, parsePortalConfig } from './portal-config'
import type { ResolvedPortalModule } from './portal-config'
import type { ContentView, Membership, PluginManifest, PortalConfig, Space, User } from './types'

/**
 * Community home forms are plugin-like presets, not one fixed layout:
 *   - `entry`  the original portal list (still a first-class choice)
 *   - `stream` one column of plugin content streams
 *   - `grid`   two columns of content cards
 *   - `hc`     HC-style blog stream (the shape community #1 will use in M3)
 *
 * The config rules live in `lib/portal-config.ts`; this module adds persistence and the
 * batched stream read used by the server-rendered home.
 */

export {
  DEFAULT_PORTAL_LIMIT,
  MAX_PORTAL_LIMIT,
  MAX_PORTAL_MODULES,
  PORTAL_PRESETS,
  effectivePreset,
  isPortalPreset,
  layoutFromPortal,
  normalizePortalConfig,
  parsePortalConfig,
  resolvePortalModules,
} from './portal-config'
export type { ResolvedPortalModule } from './portal-config'

export async function savePortalConfig(spaceId: string, raw: unknown, actor: string): Promise<PortalConfig> {
  const portal = parsePortalConfig(raw)
  await withLock(p.spaceManifest(spaceId), async () => {
    const manifest = await loadCommunityManifest(spaceId)
    manifest.portal = portal
    // Keep the legacy string list authoritative for templates and old readers. The
    // ordered modules come first; everything else already in layout (chat, join plugins,
    // unlisted installs) trails so templates do not silently lose it.
    const moduleIds = layoutFromPortal(portal)
    const rest = manifest.layout.filter((pluginId) => !moduleIds.includes(pluginId))
    manifest.layout = [...moduleIds, ...rest]
    await saveCommunityManifest(spaceId, manifest)
  })
  await appendCommunityAudit(spaceId, {
    actor,
    action: 'portal.update',
    targetType: 'portal',
    targetId: spaceId,
    meta: { preset: portal.preset, modules: portal.modules },
  })
  return portal
}

// ---------------------------------------------------------------------------
// Home streams
// ---------------------------------------------------------------------------

export interface PortalStreamItem {
  id: string
  pluginId: string
  title?: string
  excerpt: string
  media: string[]
  createdAt: number
  authorName: string | null
  authorColor: string | null
  authorImage: string | null
  anonymous: boolean
  mine: boolean
  href: string
  answerCount?: number
}

export interface PortalStream {
  pluginId: string
  pluginName: string
  route: string
  items: PortalStreamItem[]
}

function excerptOf(body: string, length = 120): string {
  const text = body.replace(/\s+/g, ' ').trim()
  return text.length > length ? `${text.slice(0, length)}…` : text
}

function firstLocalImage(body: string, spaceId: string): string | null {
  const match = /!\[[^\]]*\]\(([^)\s]+)\)/.exec(body)
  return match && isCommunityMediaUrl(match[1], spaceId) ? match[1] : null
}

function routeOf(plugin: PluginManifest): string {
  const nav = plugin.surfaces.find((surface) => surface.type === 'nav')
  return nav && nav.type === 'nav' ? nav.route : plugin.id
}

function visibleItems<T extends ContentView>(items: T[]): T[] {
  // The home stream is a reading surface, not a moderation queue: hidden rows never
  // appear here even for owners/admins.
  return items.filter((item) => item.hiddenAt === null)
}

/**
 * Read the items for every `stream` module. One call per plugin with a small limit;
 * the home page is server-rendered, so this adds no client requests.
 */
export async function loadPortalStreams(input: {
  community: Space
  viewer: User
  membership: Membership
  modules: ResolvedPortalModule[]
}): Promise<PortalStream[]> {
  const streams: PortalStream[] = []
  // One users read for the whole portal; each list would otherwise re-read users.json
  // once per rendered row.
  const users = new Map((await loadUsers()).map((user) => [user.username, user] as const))
  for (const module of input.modules) {
    if (module.mode !== 'stream') continue
    const limit = Math.min(module.limit, MAX_PORTAL_LIMIT)
    const base = {
      community: input.community,
      viewer: input.viewer,
      membership: input.membership,
      users,
    }
    const route = routeOf(module.plugin)
    let items: PortalStreamItem[] = []

    if (module.plugin.id === 'blog') {
      const posts = visibleItems(await listBlogPosts({ ...base, limit: limit + 5 })).slice(0, limit)
      items = posts.map((post) => ({
        id: post.id,
        pluginId: 'blog',
        title: post.title,
        excerpt: blogExcerpt(post.body, 90),
        media: [
          ...post.media.filter((url) => isCommunityMediaUrl(url, input.community.id)),
          ...(firstLocalImage(post.body, input.community.id)
            ? [firstLocalImage(post.body, input.community.id)!]
            : []),
        ].slice(0, 1),
        createdAt: post.createdAt,
        authorName: post.authorName,
        authorColor: post.authorColor,
        authorImage: post.authorImage,
        anonymous: post.anonymous,
        mine: post.mine,
        href: `/c/${input.community.slug}/blog/${post.id}?from=home`,
      }))
    } else if (module.plugin.id === 'qa') {
      const questions = visibleItems(await listQaQuestions({ ...base, limit: limit + 5 })).slice(0, limit)
      items = questions.map((question) => ({
        id: question.id,
        pluginId: 'qa',
        title: question.title,
        excerpt: excerptOf(question.body, 90),
        media: [],
        createdAt: question.createdAt,
        authorName: question.authorName,
        authorColor: question.authorColor,
        authorImage: question.authorImage,
        anonymous: question.anonymous,
        mine: question.mine,
        href: `/c/${input.community.slug}/qa/${question.id}?from=home`,
        answerCount: question.answerCount,
      }))
    } else if (module.plugin.id === 'feed') {
      const posts = visibleItems(
        await listContentView({
          ...base,
          pluginId: 'feed',
          limit: limit + 5,
        }),
      ).slice(0, limit)
      items = posts.map((post) => ({
        id: post.id,
        pluginId: 'feed',
        excerpt: excerptOf(post.body, 120),
        media: post.media.filter((url) => isCommunityMediaUrl(url, input.community.id)).slice(0, 1),
        createdAt: post.createdAt,
        authorName: post.authorName,
        authorColor: post.authorColor,
        authorImage: post.authorImage,
        anonymous: post.anonymous,
        mine: post.mine,
        href: `/c/${input.community.slug}/feed`,
      }))
    } else {
      continue
    }

    streams.push({
      pluginId: module.plugin.id,
      pluginName: module.plugin.name,
      route,
      items,
    })
  }
  return streams
}

import { loadSpaces } from './communities'
import { loadContent } from './content'
import { blogCover, blogExcerpt } from './blog'
import { isCommunityMediaUrl } from './media-url'
import { getEnabledPlugins } from './plugins/host'
import { exploredPrograms, loadPrograms, type MiniProgram } from './programs'
import { PROGRAM_DEFAULT_CATEGORY } from './program-categories'
import { findUser } from './users'
import type { PortalStreamItem } from './portal'
import type { Content } from './types'

export interface ExploreItem {
  id: string
  spaceId: string
  spaceSlug: string
  spaceName: string
  spaceAvatarColor: string
  spaceAvatarImage: string | null
  pluginId: string
  pluginName: string
  title?: string
  body: string
  /** Plain teaser: Markdown markers/images stripped for a blog, raw body otherwise. */
  excerpt: string
  /** First local image, shown as the card cover; null when the post has none. */
  cover: string | null
  media: string[]
  createdAt: number
  authorName: string
  authorColor: string
  authorImage: string | null
  /** Where a reader opens this item; a public blog goes straight to its detail page. */
  href: string
  /**
   * A mini program is a sandboxed run page, not a text post: no body/media, and the
   * author is hidden from explore readers (only the community is named).
   */
  program?: { title: string; category: string }
}

/**
 * Public content across public communities, newest first — the data behind `/explore`.
 *
 * The filters are deliberately at the READ side too, not only at write time: a community
 * can be switched from public to private after posting, and a post can be hidden. Only
 * `visibility === 'public'`, visible items in currently-public communities qualify.
 *
 * Anonymous content can never be public (createContent forces `members`), but the guard
 * stays: an anonymous body in a public list is the worst possible leak.
 */
export async function listPublicExplore(limit = 30): Promise<ExploreItem[]> {
  const spaces = (await loadSpaces()).filter(
    (space) => space.kind === 'community' && space.visibility === 'public' && !space.hiddenAt,
  )

  const items: ExploreItem[] = []
  for (const space of spaces) {
    let plugins
    try {
      plugins = await getEnabledPlugins(space.id)
    } catch {
      continue
    }
    for (const plugin of plugins) {
      let content: Content[]
      try {
        content = await loadContent(space.id, plugin.id)
      } catch {
        continue
      }
      for (const item of content) {
        // A Q&A answer is public only because its question is; listing it separately
        // would surface a reply without the question it belongs to.
        if (item.parentId) continue
        if (item.visibility !== 'public' || item.hiddenAt !== null || item.anonymous) {
          continue
        }
        const author = await findUser(item.authorUsername)
        const spaceBase = `/c/${space.slug}`
        const isBlog = plugin.id === 'blog'
        // Only this community's own media route; never a foreign URL.
        const media = item.media.filter((url) => isCommunityMediaUrl(url, space.id))
        items.push({
          id: item.id,
          spaceId: space.id,
          spaceSlug: space.slug,
          href: isBlog ? `${spaceBase}/blog/${item.id}` : spaceBase,
          spaceName: space.name,
          spaceAvatarColor: space.theme.primary,
          spaceAvatarImage: space.avatarImage ?? null,
          pluginId: plugin.id,
          pluginName: plugin.name,
          ...(item.title ? { title: item.title } : {}),
          body: item.body,
          // A blog card must not print `![](/api/media/...)` as text: use the same
          // teaser/cover rules as the blog index, including Markdown-embedded images.
          excerpt: isBlog ? blogExcerpt(item.body, 180) : item.body,
          cover: isBlog ? blogCover(item, space.id) : (media[0] ?? null),
          media,
          createdAt: item.createdAt,
          authorName: author?.displayName ?? item.authorUsername,
          authorColor: author?.avatarColor ?? '#64748b',
          authorImage: author?.avatarImage ?? null,
        })
      }
    }

    // Mini programs are not Content rows: the community owner/admin publishes one to
    // explore explicitly, and only a public community with a live, visible program
    // lists it. Read-time filtering keeps a stale flag from leaking after a switch.
    if (plugins.some((plugin) => plugin.id === 'programs')) {
      let published: MiniProgram[]
      try {
        published = exploredPrograms(await loadPrograms(space.id))
      } catch {
        published = []
      }
      for (const program of published) {
        const version = program.live
        if (!version) continue
        items.push({
          id: program.id,
          spaceId: space.id,
          spaceSlug: space.slug,
          href: `/c/${space.slug}/programs/${program.id}`,
          spaceName: space.name,
          spaceAvatarColor: space.theme.primary,
          spaceAvatarImage: space.avatarImage ?? null,
          pluginId: 'programs',
          pluginName: '小程序',
          title: version.title,
          // Programs carry no text body; the card shows the category instead.
          body: '',
          excerpt: '',
          cover: null,
          media: [],
          createdAt: program.exploreAt ?? program.updatedAt,
          // The community is the public face of a program; its author is not exposed.
          authorName: space.name,
          authorColor: space.theme.primary,
          authorImage: null,
          program: {
            title: version.title,
            category: version.category ?? PROGRAM_DEFAULT_CATEGORY,
          },
        })
      }
    }
  }

  return items.sort((left, right) => right.createdAt - left.createdAt).slice(0, limit)
}

/**
 * Explore items as portal-stream rows.
 *
 * 探索 is a Space of its own kind, so it should render with the SAME cards, spacing and
 * grid rules as a community's streams. `PortalCard` and `StreamSection` are the single
 * visual language; this adapter is the only place that knows explore has its own item
 * shape. The community name is the identity on the card (the author stays hidden for
 * programs, and a public post already shows its author inside the card meta).
 */
export function exploreStreamItems(items: ExploreItem[]): PortalStreamItem[] {
  return items.map((item) => ({
    id: item.id,
    pluginId: item.pluginId,
    ...(item.title ? { title: item.title } : {}),
    excerpt: item.excerpt,
    media: item.cover ? [item.cover] : [],
    createdAt: item.createdAt,
    // A program's public face is its community, not its author; its "author" cell reads
    // as the plugin kind so the card does not print the community name twice.
    authorName: item.program ? '小程序' : item.authorName,
    authorColor: item.program ? item.spaceAvatarColor : item.authorColor,
    authorImage: item.program ? null : item.authorImage,
    anonymous: false,
    mine: false,
    href: item.href,
    // The card's meta line names the source community for every kind.
    categoryLabel: item.spaceName,
    visibility: 'public' as const,
  }))
}

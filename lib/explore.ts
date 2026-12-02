import { loadSpaces } from './communities'
import { loadContent } from './content'
import { blogCover, blogExcerpt } from './blog'
import { isCommunityMediaUrl } from './media-url'
import { getEnabledPlugins } from './plugins/host'
import { findUser } from './users'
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
  }

  return items.sort((left, right) => right.createdAt - left.createdAt).slice(0, limit)
}

import { createContent, listContentView, loadContent, updateContent } from './content'
import { isCommunityMediaUrl } from './media-url'
import { isBlogCategory } from './blog-categories'
import { canViewContent } from './visibility'
import type { Content, ContentView, ContentVisibility, Membership, PluginManifest, Space, User } from './types'

/**
 * Blog is a thin layer over the kernel Content service: a post is a Content row with a
 * title and `format: 'markdown'`. Everything that matters for safety — anonymity,
 * visibility clamping, hide/restore, audit — stays in the kernel.
 */

export const MAX_BLOG_TITLE = 120

export async function listBlogPosts(input: {
  community: Space
  viewer: User
  membership?: Membership | null
  limit?: number
  before?: number
  users?: Map<string, User>
  excludeHidden?: boolean
  /** Only this author's posts ("我的文章"); visibility is still enforced by the kernel. */
  author?: string
  query?: string
  /** Topic keys; a board filter maps to its topics before calling this. */
  categories?: string[]
  /** Only these post ids (the "只看关注" view). */
  ids?: string[]
}): Promise<ContentView[]> {
  return listContentView({
    community: input.community,
    pluginId: 'blog',
    viewer: input.viewer,
    membership: input.membership,
    limit: input.limit,
    before: input.before,
    parentId: null,
    // HC's blog list lived by "last touched", not "first published": an edited post
    // jumps back to the top. Keep that here, including the `before` page cursor.
    orderBy: 'updated',
    users: input.users,
    excludeHidden: input.excludeHidden,
    author: input.author,
    query: input.query,
    categories: input.categories,
    ids: input.ids,
  })
}

export async function getBlogPost(spaceId: string, postId: string): Promise<Content | null> {
  return (await loadContent(spaceId, 'blog')).find((item) => item.id === postId) ?? null
}

export async function createBlogPost(input: {
  community: Space
  plugin: PluginManifest
  author: User
  title: string
  body: string
  media: string[]
  visibility: ContentVisibility
  category?: string
}): Promise<Content> {
  if (!input.title.trim()) throw new Error('empty_title')
  if (input.category !== undefined && !isBlogCategory(input.category)) throw new Error('invalid_category')
  return createContent({
    community: input.community,
    plugin: input.plugin,
    author: input.author,
    title: input.title,
    body: input.body,
    media: input.media,
    anonymous: false,
    visibility: input.visibility,
    format: 'markdown',
    ...(input.category ? { category: input.category } : {}),
  })
}

/** Comments are child Content rows, so kernel visibility/anonymity/hide rules apply. */
export async function listBlogComments(input: {
  community: Space
  viewer: User
  membership: Membership | null
  postId: string
}): Promise<ContentView[]> {
  return listContentView({
    community: input.community,
    pluginId: 'blog',
    viewer: input.viewer,
    membership: input.membership,
    parentId: input.postId,
    order: 'asc',
    limit: 500,
    // HC never rendered a removed comment, not even to the owner. Showing it greyed to a
    // moderator still reads as "the deleted comment came back"; keep the thread clean.
    excludeHidden: true,
  })
}

export async function createBlogComment(input: {
  community: Space
  plugin: PluginManifest
  author: User
  post: Content
  viewer: User
  membership: Membership | null
  body: string
}): Promise<Content> {
  if (!canViewContent(input.post, input.viewer)) throw new Error('forbidden')
  const body = input.body.trim()
  if (!body) throw new Error('empty_content')
  return createContent({
    community: input.community,
    plugin: input.plugin,
    author: input.author,
    body,
    media: [],
    anonymous: false,
    // A comment inherits the post's audience: commenting never widens who can read it.
    visibility: input.post.visibility,
    parentId: input.post.id,
    format: 'plain',
  })
}

/** postId → visible comment count, for cards and detail headers. */
export async function blogCommentCounts(spaceId: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  for (const item of await loadContent(spaceId, 'blog')) {
    if (!item.parentId || item.hiddenAt) continue
    counts.set(item.parentId, (counts.get(item.parentId) ?? 0) + 1)
  }
  return counts
}

export async function updateBlogPost(input: {
  community: Space
  item: Content
  actor: User
  title: string
  body: string
  category?: string
  plugin?: PluginManifest
  visibility?: ContentVisibility
}): Promise<Content> {
  if (!input.title.trim()) throw new Error('empty_title')
  if (input.category !== undefined && !isBlogCategory(input.category)) throw new Error('invalid_category')
  return updateContent({
    community: input.community,
    item: input.item,
    actor: input.actor,
    title: input.title,
    body: input.body,
    format: 'markdown',
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.plugin ? { plugin: input.plugin } : {}),
    ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
  })
}

/**
 * The first image a blog card can use as a cover: an uploaded attachment, or the first
 * local Markdown image. Foreign URLs are ignored — the feed must not embed them.
 */
export function blogCover(post: { body: string; media: string[] }, spaceId: string): string | null {
  const attached = post.media.find((url) => isCommunityMediaUrl(url, spaceId))
  if (attached) return attached
  const match = /!\[[^\]]*\]\(([^)\s]+)\)/.exec(post.body)
  return match && isCommunityMediaUrl(match[1], spaceId) ? match[1] : null
}

/** A plain-text teaser for cards. Markdown markers are stripped, not rendered. */
export function blogExcerpt(body: string, length = 140): string {
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > length ? `${text.slice(0, length)}…` : text
}

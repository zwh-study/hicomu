import { createContent, listContentView, loadContent, updateContent } from './content'
import { isCommunityMediaUrl } from './media-url'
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
}): Promise<ContentView[]> {
  return listContentView({
    community: input.community,
    pluginId: 'blog',
    viewer: input.viewer,
    membership: input.membership,
    limit: input.limit,
    before: input.before,
    parentId: null,
    users: input.users,
    excludeHidden: input.excludeHidden,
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
}): Promise<Content> {
  if (!input.title.trim()) throw new Error('empty_title')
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
  })
}

export async function updateBlogPost(input: {
  community: Space
  item: Content
  actor: User
  title: string
  body: string
}): Promise<Content> {
  if (!input.title.trim()) throw new Error('empty_title')
  return updateContent({
    community: input.community,
    item: input.item,
    actor: input.actor,
    title: input.title,
    body: input.body,
    format: 'markdown',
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

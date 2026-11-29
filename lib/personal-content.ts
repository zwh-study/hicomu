import { blogExcerpt } from './blog'
import { getHomeForUser, listCommunitiesForUser } from './communities'
import { loadContent } from './content'
import { loadCommunityManifest } from './plugins/host'
import type { Content, Space, User } from './types'

/**
 * The "我的内容" read model: every blog post this user still owns in a space they can
 * write to, plus the spaces they may move it to. v1 is blog-only by product decision.
 */

export interface PersonalBlogPost {
  id: string
  spaceId: string
  spaceKind: Space['kind']
  spaceSlug: string
  spaceName: string
  title?: string
  excerpt: string
  visibility: Content['visibility']
  createdAt: number
  href: string
}

export interface BlogDestination {
  id: string
  kind: Space['kind']
  slug: string
  name: string
}

async function blogEnabled(spaceId: string): Promise<boolean> {
  try {
    const manifest = await loadCommunityManifest(spaceId)
    return manifest.plugins.some((install) => install.id === 'blog' && install.enabled)
  } catch {
    return false
  }
}

function blogHref(space: { kind: Space['kind']; slug: string }, contentId: string): string {
  return `${space.kind === 'home' ? '/h' : '/c'}/${space.slug}/blog/${contentId}`
}

function toPost(space: Space, item: Content): PersonalBlogPost {
  return {
    id: item.id,
    spaceId: space.id,
    spaceKind: space.kind,
    spaceSlug: space.slug,
    spaceName: space.name,
    ...(item.title ? { title: item.title } : {}),
    excerpt: blogExcerpt(item.body, 100),
    visibility: item.visibility,
    createdAt: item.createdAt,
    href: blogHref(space, item.id),
  }
}

async function postsIn(space: Space, username: string): Promise<PersonalBlogPost[]> {
  if (!(await blogEnabled(space.id))) return []
  const items = await loadContent(space.id, 'blog')
  return items
    .filter(
      (item) =>
        item.authorUsername === username &&
        !item.parentId &&
        !item.hiddenAt &&
        !item.movedAt,
    )
    .map((item) => toPost(space, item))
}

export async function loadPersonalContent(user: User): Promise<{
  posts: PersonalBlogPost[]
  destinations: BlogDestination[]
}> {
  const home = await getHomeForUser(user.username)
  const communities = await listCommunitiesForUser(user.username)

  const destinations: BlogDestination[] = []
  if (home && (await blogEnabled(home.id))) {
    destinations.push({ id: home.id, kind: 'home', slug: home.slug, name: home.name })
  }
  for (const community of communities) {
    if (await blogEnabled(community.id)) {
      destinations.push({
        id: community.id,
        kind: 'community',
        slug: community.slug,
        name: community.name,
      })
    }
  }

  const posts: PersonalBlogPost[] = []
  if (home) posts.push(...(await postsIn(home, user.username)))
  for (const community of communities) {
    posts.push(...(await postsIn(community, user.username)))
  }
  posts.sort((left, right) => right.createdAt - left.createdAt)
  return { posts: posts.slice(0, 200), destinations }
}

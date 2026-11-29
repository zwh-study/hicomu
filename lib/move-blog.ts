import { appendCommunityAudit } from './audit'
import { getMembership } from './communities'
import { createContent, markContentMoved } from './content'
import { copyMediaToSpace } from './media'
import { isCommunityMediaUrl } from './media-url'
import { assertPluginEnabled } from './plugins/host'
import { getPlugin } from './plugins/registry'
import { withLock } from './store'
import type { Content, Membership, Space, User } from './types'

/**
 * v1 personal-asset move: blog only, move (not copy). The author's content belongs to
 * them, so they can relocate it from any space they can still write to into their home or
 * another community where they are a member and blog is enabled. The source keeps a moved
 * marker; its feed and direct link stop showing the post to everyone but the author.
 */

const IMAGE_RE = /!\[[^\]]*\]\(([^)\s]+)\)/g

function canWrite(space: Space, username: string, membership: Membership | null): boolean {
  if (space.kind === 'home') return space.ownerUsername === username
  return membership !== null
}

/**
 * Copy every source-space image referenced by the post into the destination and rewrite
 * URLs. Foreign URLs are left alone (they were never ours to gate).
 */
async function copyMedia(input: {
  from: Space
  to: Space
  actor: User
  body: string
  media: string[]
}): Promise<{ body: string; media: string[] }> {
  const urls = new Set<string>()
  for (const url of input.media) {
    if (isCommunityMediaUrl(url, input.from.id)) urls.add(url)
  }
  for (const match of input.body.matchAll(IMAGE_RE)) {
    if (isCommunityMediaUrl(match[1], input.from.id)) urls.add(match[1])
  }

  const replacements = new Map<string, string>()
  for (const url of urls) {
    replacements.set(
      url,
      await copyMediaToSpace({
        fromSpaceId: input.from.id,
        toSpaceId: input.to.id,
        uploader: input.actor.username,
        url,
      }),
    )
  }

  let body = input.body
  for (const [from, to] of replacements) body = body.split(from).join(to)
  const media = input.media
    .map((url) => replacements.get(url) ?? url)
    .filter((url) => isCommunityMediaUrl(url, input.to.id))

  return { body, media }
}

export async function moveBlogPost(input: {
  from: Space
  to: Space
  item: Content
  actor: User
}): Promise<Content> {
  const { from, to, item, actor } = input
  if (from.kind === to.kind && from.id === to.id) throw new Error('same_space')
  if (from.hiddenAt || to.hiddenAt) throw new Error('invalid_space')
  if (item.spaceId !== from.id || item.pluginId !== 'blog' || item.parentId) {
    throw new Error('not_a_blog_post')
  }
  if (item.authorUsername !== actor.username) throw new Error('forbidden')
  if (item.hiddenAt !== null) throw new Error('hidden_content')
  if (item.movedAt) throw new Error('already_moved')

  await assertPluginEnabled(from.id, 'blog')
  await assertPluginEnabled(to.id, 'blog')

  const fromMembership = from.kind === 'community' ? await getMembership(from.id, actor.username) : null
  if (!canWrite(from, actor.username, fromMembership)) throw new Error('forbidden')
  const toMembership = to.kind === 'community' ? await getMembership(to.id, actor.username) : null
  if (!canWrite(to, actor.username, toMembership)) throw new Error('destination_not_writable')

  return withLock(`move-content:${item.id}`, async () => {
    const copied = await copyMedia({
      from,
      to,
      actor,
      body: item.body,
      media: item.media,
    })
    const created = await createContent({
      community: to,
      plugin: getPlugin('blog'),
      author: actor,
      title: item.title,
      body: copied.body,
      media: copied.media,
      anonymous: false,
      visibility: to.kind === 'home' ? 'members' : item.visibility,
      format: item.format ?? 'markdown',
    })
    await markContentMoved({
      community: from,
      item,
      actor,
      toSpace: to,
      toContentId: created.id,
    })
    try {
      await appendCommunityAudit(to.id, {
        actor: actor.username,
        action: 'content.move-in',
        targetType: 'content',
        targetId: created.id,
        meta: { fromSpaceId: from.id, fromContentId: item.id },
      })
    } catch {
      // The move itself succeeded; an audit write must not make the caller think otherwise.
    }
    return created
  })
}

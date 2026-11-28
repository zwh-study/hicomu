import { getMembership } from './communities'
import { id } from './ids'
import { p } from './paths'
import { appendJsonl, readJsonl } from './store'
import { clampContentVisibility } from './visibility'
import { appendCommunityAudit } from './audit'
import { findUser } from './users'
import type {
  Community,
  Content,
  ContentView,
  ContentVisibility,
  Membership,
  PluginManifest,
  User,
} from './types'

type ContentEvent =
  | { type: 'create'; item: Content }
  | { type: 'update'; id: string; body?: string; at: number }
  // `by` is never read by the reducer. It is nulled whenever recording the hider would
  // narrow down the author of an anonymous post (see hideContent).
  | { type: 'hide'; id: string; at: number; by: string | null }

const MAX_BODY_LENGTH = 100_000
const MAX_MEDIA = 9
const DEFAULT_LIST_LIMIT = 30

function fileOf(communityId: string, pluginId: string): string {
  return p.communityContent(communityId, pluginId)
}

function assertSameCommunity(community: Community, item: Content): void {
  if (item.communityId !== community.id) throw new Error('community_mismatch')
}

export async function loadContent(communityId: string, pluginId: string): Promise<Content[]> {
  const events = await readJsonl<ContentEvent>(fileOf(communityId, pluginId))
  const byId = new Map<string, Content>()
  for (const event of events) {
    if (event.type === 'create') {
      byId.set(event.item.id, { ...event.item })
    } else if (event.type === 'update') {
      const item = byId.get(event.id)
      if (item) {
        if (typeof event.body === 'string') item.body = event.body
        item.editedAt = event.at
      }
    } else if (event.type === 'hide') {
      const item = byId.get(event.id)
      if (item) item.hiddenAt = event.at
    }
  }
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt)
}

export function canModerate(community: Community, membership: Membership | null): boolean {
  return (
    membership !== null &&
    membership.communityId === community.id &&
    (membership.role === 'owner' || membership.role === 'admin')
  )
}

export async function createContent(input: {
  community: Community
  plugin: PluginManifest
  author: User
  body: string
  media: string[]
  anonymous: boolean
  visibility: ContentVisibility
}): Promise<Content> {
  const body = input.body.trim()
  if (!body) throw new Error('empty_content')
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_LENGTH) throw new Error('content_too_long')
  if (input.anonymous && !input.plugin.supportsAnonymous) throw new Error('anonymous_not_supported')
  if (!Array.isArray(input.media) || input.media.some((entry) => typeof entry !== 'string')) {
    throw new Error('invalid_media')
  }
  if (input.media.length > MAX_MEDIA) throw new Error('too_many_media')
  const clamped = clampContentVisibility(input.community, input.plugin, input.visibility)
  // Anonymous content never goes public, even when the community and plugin both allow it.
  const visibility: ContentVisibility = input.anonymous && clamped === 'public' ? 'members' : clamped
  const item: Content = {
    id: id(),
    communityId: input.community.id,
    pluginId: input.plugin.id,
    authorUsername: input.author.username,
    anonymous: input.anonymous,
    visibility,
    body,
    media: input.media,
    createdAt: Date.now(),
    editedAt: null,
    hiddenAt: null,
  }
  await appendJsonl(fileOf(input.community.id, input.plugin.id), { type: 'create', item } satisfies ContentEvent)
  return item
}

export async function updateContent(input: {
  community: Community
  item: Content
  actor: User
  body: string
}): Promise<Content> {
  assertSameCommunity(input.community, input.item)
  // Authorship is what grants edit rights — an anonymised record still belongs to its author.
  if (input.item.authorUsername !== input.actor.username) throw new Error('forbidden')
  const body = input.body.trim()
  if (!body) throw new Error('empty_content')
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_LENGTH) throw new Error('content_too_long')
  const at = Date.now()
  await appendJsonl(fileOf(input.community.id, input.item.pluginId), {
    type: 'update',
    id: input.item.id,
    body,
    at,
  } satisfies ContentEvent)
  return { ...input.item, body, editedAt: at }
}

export async function hideContent(input: {
  community: Community
  item: Content
  actor: User
  membership: Membership | null
}): Promise<void> {
  assertSameCommunity(input.community, input.item)
  const isAuthor = input.item.authorUsername === input.actor.username
  if (!isAuthor && !canModerate(input.community, input.membership)) throw new Error('forbidden')
  // Already hidden — no duplicate event or audit row.
  if (input.item.hiddenAt !== null) return

  // The audit channel is an anonymity leak if it records the author of an anonymous post,
  // so a self-hide by the author is recorded as actorless. A moderator hiding someone's
  // anonymous post is named (their identity is not the secret), but the event's `by` is still
  // nulled so nothing reversible to the author is persisted.
  const anonymous = input.item.anonymous
  const by = anonymous ? null : input.actor.username
  await appendJsonl(fileOf(input.community.id, input.item.pluginId), {
    type: 'hide',
    id: input.item.id,
    at: Date.now(),
    by,
  } satisfies ContentEvent)

  const selfHideOfAnonymous = anonymous && isAuthor
  if (!selfHideOfAnonymous) {
    await appendCommunityAudit(input.community.id, {
      actor: input.actor.username,
      action: 'content.hide',
      targetType: 'content',
      targetId: input.item.id,
    })
  }
}

/**
 * The product's core promise: an anonymous post never carries its author back to anyone
 * but the author themselves. Site admins get no exception here either — revealing an
 * author requires the explicit, audited unmask route (Task 11), never a read projection.
 */
export async function projectContent(
  item: Content,
  viewer: User,
  _community: Community,
  _membership: Membership | null,
): Promise<ContentView> {
  const isAuthor = viewer.username === item.authorUsername
  const hideAuthor = item.anonymous && !isAuthor
  // Display names are resolved at the kernel boundary, not by each UI. A username is
  // an identifier (like a WeChat ID), never a label. The name vanishes together with
  // the identity for anonymous posts, so no code can accidentally "helpfully" show it.
  const author = hideAuthor ? null : await findUser(item.authorUsername)
  return {
    id: item.id,
    communityId: item.communityId,
    pluginId: item.pluginId,
    authorUsername: hideAuthor ? null : item.authorUsername,
    authorName: hideAuthor ? null : author?.displayName ?? item.authorUsername,
    anonymous: item.anonymous,
    mine: isAuthor,
    visibility: item.visibility,
    body: item.body,
    media: item.media,
    createdAt: item.createdAt,
    editedAt: item.editedAt,
    hiddenAt: item.hiddenAt,
  }
}

export async function listContentView(input: {
  community: Community
  pluginId: string
  viewer: User
  membership?: Membership | null
  limit?: number
  before?: number
}): Promise<ContentView[]> {
  const items = await loadContent(input.community.id, input.pluginId)
  // `undefined` means "caller did not look it up" — resolve it. An explicit `null`
  // means "known non-member" and is honoured as such.
  const membership =
    input.membership === undefined
      ? await getMembership(input.community.id, input.viewer.username)
      : input.membership
  const moderator = canModerate(input.community, membership)
  const visible = items.filter((item) => {
    // Hidden posts stay visible to moderators and to their own author only.
    if (item.hiddenAt && !moderator && item.authorUsername !== input.viewer.username) return false
    if (input.before && item.createdAt >= input.before) return false
    return true
  })
  const page = visible.slice(0, input.limit ?? DEFAULT_LIST_LIMIT)
  // Resolved sequentially on purpose: a page is at most a few dozen items and the user
  // lookup is a local file read. Promise.all here would burst a dozen reads at once.
  const out: ContentView[] = []
  for (const item of page) {
    out.push(await projectContent(item, input.viewer, input.community, membership))
  }
  return out
}

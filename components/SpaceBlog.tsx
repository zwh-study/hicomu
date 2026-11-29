import Link from 'next/link'
import { notFound } from 'next/navigation'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { getSpaceById } from '@/lib/communities'
import { blogCover, blogExcerpt, getBlogPost, listBlogPosts } from '@/lib/blog'
import { projectContent } from '@/lib/content'
import { isLocalMedia } from './FeedComposer'
import { BackLink } from './BackLink'
import { MarkdownBody } from './MarkdownBody'
import { BlogEditor } from './BlogEditor'
import { BlogPostActions } from './BlogPostActions'
import { Avatar } from './Avatar'
import { PortalCard } from './PortalCard'
import type { Membership, Space, User } from '@/lib/types'

/**
 * Everything a blog page needs to know about the space it renders in. Communities and
 * homes share the same Content kernel and the same UI; they differ only in how access is
 * resolved, which the route page decides before mounting these views.
 */
export interface SpaceBlogContext {
  space: Space
  viewer: User
  membership: Membership | null
  canModerate: boolean
  canWrite: boolean
  /** `/c/<slug>` or `/h/<slug>`. */
  spaceBase: string
  /** `/api/communities/<id>` or `/api/homes/<id>`. */
  apiBase: string
  /** What `visibility: 'members'` means here; homes have no members. */
  membersLabel: string
  /** Communities only: the post can be shared to 探索. */
  supportsPublic: boolean
  /** Homes show the audience on a post; communities keep the M2.6 look. */
  showAudience: boolean
}

/** The community side of the shared blog views; mirrors the M2.6 membership rules. */
export function communityBlogContext(
  space: Space,
  viewer: User,
  membership: Membership,
): SpaceBlogContext {
  return {
    space,
    viewer,
    membership,
    canModerate: membership.role === 'owner' || membership.role === 'admin',
    canWrite: true,
    spaceBase: `/c/${space.slug}`,
    apiBase: `/api/communities/${space.id}`,
    membersLabel: '成员可见',
    supportsPublic: space.visibility === 'public',
    showAudience: false,
  }
}

/**
 * The home side. There is no member table: the owner can write and moderate, everyone
 * else who passed `homeAccess` reads. Per-post "public" is deliberately not offered —
 * the home's own visibility is the privacy switch, so posts stay `members` and inherit it.
 */
export function homeBlogContext(space: Space, viewer: User): SpaceBlogContext {
  const isOwner = viewer.username === space.ownerUsername
  const membersLabel =
    space.visibility === 'self'
      ? '仅自己可见'
      : space.visibility === 'friends'
        ? '朋友可见'
        : '公开可见'
  return {
    space,
    viewer,
    membership: null,
    canModerate: isOwner,
    canWrite: isOwner,
    spaceBase: `/h/${space.slug}`,
    apiBase: `/api/homes/${space.id}`,
    membersLabel,
    supportsPublic: false,
    showAudience: true,
  }
}

/**
 * Blog index, HC-style: a compose key (members/owner only) then a cover grid.
 * Shared by `/c/<slug>/blog` and `/h/<slug>/blog`.
 */
export async function SpaceBlogIndex({ ctx }: { ctx: SpaceBlogContext }) {
  const { space, viewer, membership, canModerate, canWrite, spaceBase } = ctx
  const plugin = await assertPluginEnabled(space.id, 'blog').catch(() => null)
  if (!plugin) notFound()

  const posts = await listBlogPosts({ community: space, viewer, membership })

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={spaceBase} label={space.name} />
      </div>
      <h1 className="hc-page-title">博客</h1>

      {canWrite ? (
        <Link className="hc-compose" href={`${spaceBase}/blog/new`}>
          <span className="hc-compose-icon" aria-hidden="true">
            ✏️
          </span>
          <span className="hc-compose-hint">
            {space.kind === 'home'
              ? '写点什么吧？家按你的可见性设置展示'
              : '写点什么吧？可以公开，也可以只给成员看'}
          </span>
        </Link>
      ) : null}

      {posts.length === 0 ? (
        <p className="hc-empty-line">还没有文章。</p>
      ) : (
        <div className="hc-feed-grid">
          {posts.map((post) => {
            const cover = blogCover(post, space.id)
            const badge =
              post.hiddenAt && canModerate
                ? '已隐藏'
                : post.visibility === 'public'
                  ? '公开'
                  : ctx.showAudience
                    ? ctx.membersLabel
                    : undefined
            return (
              <PortalCard
                key={post.id}
                community={space}
                badge={badge}
                badgeTone={badge === '公开' ? 'public' : 'muted'}
                item={{
                  id: post.id,
                  pluginId: 'blog',
                  title: post.title,
                  excerpt: blogExcerpt(post.body, 100),
                  media: cover ? [cover] : [],
                  createdAt: post.createdAt,
                  authorName: post.authorName,
                  authorColor: post.authorColor,
                  authorImage: post.authorImage,
                  anonymous: post.anonymous,
                  mine: post.mine,
                  href: `${spaceBase}/blog/${post.id}`,
                }}
              />
            )
          })}
        </div>
      )}
    </section>
  )
}

/** Blog detail. Shared by a community and a home. */
export async function SpaceBlogPost({
  ctx,
  postId,
  fromHome,
}: {
  ctx: SpaceBlogContext
  postId: string
  fromHome: boolean
}) {
  const { space, viewer, membership, canModerate, spaceBase, apiBase } = ctx
  const plugin = await assertPluginEnabled(space.id, 'blog').catch(() => null)
  if (!plugin) notFound()

  const post = await getBlogPost(space.id, postId)
  if (!post || post.pluginId !== 'blog' || post.parentId) notFound()
  const backHref = fromHome ? spaceBase : `${spaceBase}/blog`

  // Moved rows are gone for everyone. The author gets a tombstone pointing at the new
  // home; nobody else may confirm the old post existed.
  if (post.movedAt) {
    if (post.authorUsername !== viewer.username) notFound()
    const destination = post.movedToSpaceId ? await getSpaceById(post.movedToSpaceId) : null
    const href =
      destination && post.movedToContentId
        ? `${destination.kind === 'home' ? '/h' : '/c'}/${destination.slug}/blog/${post.movedToContentId}`
        : null
    return (
      <section>
        <div className="hc-page-head">
          <BackLink fallback={backHref} label={fromHome ? space.name : '博客'} />
        </div>
        <div className="hc-card">
          <p className="hc-home-note">
            这篇博客已经搬到
            {destination ? `「${destination.name}」` : '另一个空间'}。
          </p>
          {href ? (
            <p className="hc-home-note">
              <Link className="hc-text-button" href={href}>
                打开新位置 →
              </Link>
            </p>
          ) : null}
        </div>
      </section>
    )
  }

  // A hidden post is gone for readers (including its author); only moderators keep it,
  // because they are the ones who can restore it.
  if (post.hiddenAt && !canModerate) notFound()

  const view = await projectContent(post, viewer, space, membership)
  const images = view.media.filter((url) => isLocalMedia(url, space.id))

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={backHref} label={fromHome ? space.name : '博客'} />
      </div>

      <article className="hc-blog-post">
        <header className="hc-blog-post-head">
          <h1 className="hc-blog-post-title">{view.title ?? '（无标题）'}</h1>
          <p className="hc-blog-post-meta">
            {!view.anonymous ? (
              <Avatar
                name={view.authorName ?? '匿名'}
                color={view.authorColor ?? '#64748b'}
                image={view.authorImage}
                size={22}
              />
            ) : null}
            <span>{view.authorName ?? '匿名'}</span>
            <time dateTime={new Date(view.createdAt).toISOString()} suppressHydrationWarning>
              {new Date(view.createdAt).toLocaleString()}
            </time>
            {view.editedAt ? <span>已编辑</span> : null}
            {view.visibility === 'public' ? <span className="hc-badge">公开</span> : null}
            {view.hiddenAt ? <span className="hc-badge">已隐藏</span> : null}
            {ctx.showAudience && view.visibility !== 'public' ? (
              <span className="hc-badge">{ctx.membersLabel}</span>
            ) : null}
          </p>
        </header>

        <MarkdownBody source={view.body} />

        {images.length > 0 ? (
          <div className="hc-post-media">
            {images.map((url) => (
              <img key={url} src={url} alt="" className="hc-post-image" loading="lazy" data-hc-lightbox />
            ))}
          </div>
        ) : null}

        <footer className="hc-blog-post-foot">
          {view.mine && !view.hiddenAt ? (
            <Link
              className="hc-text-button"
              href={`${spaceBase}/blog/${view.id}/edit${fromHome ? '?from=home' : ''}`}
            >
              编辑
            </Link>
          ) : null}
          {view.mine && !view.hiddenAt ? (
            <Link className="hc-text-button" href="/me/content">
              搬到…
            </Link>
          ) : null}
          <BlogPostActions
            spaceId={space.id}
            postId={view.id}
            slug={space.slug}
            apiBase={apiBase}
            basePath={spaceBase}
            mine={view.mine}
            canModerate={canModerate}
            hidden={Boolean(view.hiddenAt)}
            deleteHref={backHref}
          />
        </footer>
      </article>
    </section>
  )
}

/** New blog post. The route page has already checked `canWrite`. */
export async function SpaceBlogNew({
  ctx,
  fromHome,
}: {
  ctx: SpaceBlogContext
  fromHome: boolean
}) {
  const { space, spaceBase, apiBase } = ctx
  const plugin = await assertPluginEnabled(space.id, 'blog').catch(() => null)
  if (!plugin) notFound()

  return (
    <section>
      <div className="hc-page-head">
        <BackLink
          fallback={fromHome ? spaceBase : `${spaceBase}/blog`}
          label={fromHome ? space.name : '博客'}
        />
      </div>
      <BlogEditor
        spaceId={space.id}
        slug={space.slug}
        apiBase={apiBase}
        basePath={spaceBase}
        supportsPublic={ctx.supportsPublic}
        membersLabel={ctx.membersLabel}
        from={fromHome ? 'home' : undefined}
      />
    </section>
  )
}

/** Edit an existing post. Authorship and the hidden rule are checked here. */
export async function SpaceBlogEdit({
  ctx,
  postId,
  fromHome,
}: {
  ctx: SpaceBlogContext
  postId: string
  fromHome: boolean
}) {
  const { space, viewer, spaceBase, apiBase } = ctx
  const plugin = await assertPluginEnabled(space.id, 'blog').catch(() => null)
  if (!plugin) notFound()

  const post = await getBlogPost(space.id, postId)
  // Editing is authorship-only, and a hidden or moved post has no edit affordance.
  if (!post || post.pluginId !== 'blog' || post.parentId) notFound()
  if (post.authorUsername !== viewer.username || post.hiddenAt || post.movedAt) notFound()

  return (
    <section>
      <div className="hc-page-head">
        <BackLink
          fallback={`${spaceBase}/blog/${post.id}${fromHome ? '?from=home' : ''}`}
          label="文章"
        />
      </div>
      <BlogEditor
        spaceId={space.id}
        slug={space.slug}
        apiBase={apiBase}
        basePath={spaceBase}
        postId={post.id}
        initialTitle={post.title ?? ''}
        initialBody={post.body}
        initialMedia={post.media}
        initialVisibility={post.visibility}
        supportsPublic={ctx.supportsPublic}
        membersLabel={ctx.membersLabel}
        from={fromHome ? 'home' : undefined}
      />
    </section>
  )
}

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { getBlogPost } from '@/lib/blog'
import { projectContent } from '@/lib/content'
import { isLocalMedia } from '@/components/FeedComposer'
import { MarkdownBody } from '@/components/MarkdownBody'
import { BlogPostActions } from '@/components/BlogPostActions'
import { Avatar } from '@/components/Avatar'

export default async function BlogPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; postId: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const user = await requireUser()
  const { slug, postId } = await params
  const { from: rawFrom } = await searchParams
  const fromHome = (Array.isArray(rawFrom) ? rawFrom[0] : rawFrom) === 'home'
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()
  const plugin = await assertPluginEnabled(community.id, 'blog').catch(() => null)
  if (!plugin) notFound()

  const post = await getBlogPost(community.id, postId)
  if (!post || post.pluginId !== 'blog' || post.parentId) notFound()

  const canModerate = membership.role === 'owner' || membership.role === 'admin'
  // A hidden post is gone for members (including its author); only moderators keep it,
  // because they are the ones who can restore it.
  if (post.hiddenAt && !canModerate) notFound()

  const view = await projectContent(post, user, community, membership)
  const images = view.media.filter((url) => isLocalMedia(url, community.id))

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href={fromHome ? `/c/${community.slug}` : `/c/${community.slug}/blog`}>
          {fromHome ? `← ${community.name}` : '← 博客'}
        </Link>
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
            href={`/c/${community.slug}/blog/${view.id}/edit${fromHome ? '?from=home' : ''}`}
          >
            编辑
          </Link>
        ) : null}
        <BlogPostActions
          spaceId={community.id}
          postId={view.id}
          slug={community.slug}
          mine={view.mine}
          canModerate={canModerate}
          hidden={Boolean(view.hiddenAt)}
          deleteHref={fromHome ? `/c/${community.slug}` : `/c/${community.slug}/blog`}
        />
      </footer>
      </article>
    </section>
  )
}

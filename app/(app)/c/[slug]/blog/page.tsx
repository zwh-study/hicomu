import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { blogCover, blogExcerpt, listBlogPosts } from '@/lib/blog'
import { PortalCard } from '@/components/PortalCard'

/** Blog index, HC-style: a compose key then a cover grid. */
export default async function BlogPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()

  const plugin = await assertPluginEnabled(community.id, 'blog').catch(() => null)
  if (!plugin) notFound()

  const posts = await listBlogPosts({ community, viewer: user, membership })
  const canModerate = membership.role === 'owner' || membership.role === 'admin'

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href={`/c/${community.slug}`}>
          ← {community.name}
        </Link>
      </div>
      <h1 className="hc-page-title">博客</h1>

      <Link className="hc-compose" href={`/c/${community.slug}/blog/new`}>
        <span className="hc-compose-icon" aria-hidden="true">
          ✏️
        </span>
        <span className="hc-compose-hint">写点什么吧？可以公开，也可以只给成员看</span>
      </Link>

      {posts.length === 0 ? (
        <p className="hc-empty-line">还没有文章。</p>
      ) : (
        <div className="hc-feed-grid">
          {posts.map((post) => {
            const cover = blogCover(post, community.id)
            const badge = post.hiddenAt && canModerate ? '已隐藏' : post.visibility === 'public' ? '公开' : undefined
            return (
              <PortalCard
                key={post.id}
                community={community}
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
                  href: `/c/${community.slug}/blog/${post.id}`,
                }}
              />
            )
          })}
        </div>
      )}
    </section>
  )
}

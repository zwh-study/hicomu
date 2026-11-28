import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { listBlogPosts } from '@/lib/blog'
import type { ContentView } from '@/lib/types'

function visibilityLabel(post: ContentView): string {
  return post.visibility === 'public' ? '公开' : '成员'
}

/** Blog index, HC-style: a big compose key then a scan-friendly row list. */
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
        <div className="hc-blog-list">
          {posts.map((post) => (
            <Link
              key={post.id}
              className={post.hiddenAt ? 'hc-blog-row hc-blog-row-hidden' : 'hc-blog-row'}
              href={`/c/${community.slug}/blog/${post.id}`}
            >
              <span className={post.visibility === 'public' ? 'hc-vis-chip hc-vis-public' : 'hc-vis-chip hc-vis-members'}>
                {visibilityLabel(post)}
              </span>
              <span className="hc-blog-row-main">
                <span className="hc-blog-row-title">
                  {post.title ?? '（无标题）'}
                  {post.hiddenAt && canModerate ? <span className="hc-hidden-chip">已隐藏</span> : null}
                </span>
                <span className="hc-blog-row-meta">
                  <span>{post.authorName ?? '匿名'}</span>
                  <time dateTime={new Date(post.createdAt).toISOString()} suppressHydrationWarning>
                    {new Date(post.createdAt).toLocaleString()}
                  </time>
                </span>
              </span>
              <span className="hc-blog-row-chevron" aria-hidden="true">
                ›
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

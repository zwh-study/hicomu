import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { getBlogPost } from '@/lib/blog'
import { BlogEditor } from '@/components/BlogEditor'

export default async function EditBlogPostPage({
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
  // Editing is authorship-only, and a hidden post has no edit affordance.
  if (!post || post.pluginId !== 'blog' || post.parentId) notFound()
  if (post.authorUsername !== user.username || post.hiddenAt) notFound()

  return (
    <section>
      <div className="hc-page-head">
        <Link
          className="hc-back"
          href={`/c/${community.slug}/blog/${post.id}${fromHome ? '?from=home' : ''}`}
        >
          ← 文章
        </Link>
      </div>
      <BlogEditor
        spaceId={community.id}
        slug={community.slug}
        postId={post.id}
        initialTitle={post.title ?? ''}
        initialBody={post.body}
        initialMedia={post.media}
        initialVisibility={post.visibility}
        from={fromHome ? 'home' : undefined}
      />
    </section>
  )
}

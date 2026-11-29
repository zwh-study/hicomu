import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { BlogEditor } from '@/components/BlogEditor'

export default async function NewBlogPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const user = await requireUser()
  const { slug } = await params
  const { from: rawFrom } = await searchParams
  const fromHome = (Array.isArray(rawFrom) ? rawFrom[0] : rawFrom) === 'home'
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()
  const plugin = await assertPluginEnabled(community.id, 'blog').catch(() => null)
  if (!plugin) notFound()

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href={fromHome ? `/c/${community.slug}` : `/c/${community.slug}/blog`}>
          {fromHome ? `← ${community.name}` : '← 博客'}
        </Link>
      </div>
      <BlogEditor
        spaceId={community.id}
        slug={community.slug}
        supportsPublic={community.visibility === 'public'}
        from={fromHome ? 'home' : undefined}
      />
    </section>
  )
}

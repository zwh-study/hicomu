import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { listContentView } from '@/lib/content'
import { FeedComposer } from '@/components/FeedComposer'
import { FeedList } from '@/components/FeedList'

/**
 * Second-level plugin page. There is deliberately no second tab bar — the only way back
 * to the portal is the breadcrumb at the top.
 */
export default async function FeedPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  // Content reads are member-only in M1, so an outsider gets the same 404 as a bad slug.
  if (!membership) notFound()

  // `assertPluginEnabled` throws for a disabled/unknown plugin; a per-page throw would be a
  // 500, so turn it into "no such page".
  const plugin = await assertPluginEnabled(community.id, 'feed').catch(() => null)
  if (!plugin) notFound()

  const items = await listContentView({ community, pluginId: 'feed', viewer: user, membership })
  const canModerate = membership.role === 'owner' || membership.role === 'admin'

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href={`/c/${community.slug}`}>
          ← {community.name}
        </Link>
      </div>
      <h1 className="hc-page-title">动态</h1>
      <FeedComposer
        spaceId={community.id}
        supportsAnonymous={plugin.supportsAnonymous}
        supportsPublic={community.visibility === 'public'}
      />
      <FeedList spaceId={community.id} items={items} canModerate={canModerate} />
    </section>
  )
}

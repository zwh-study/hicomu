import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { BackLink } from '@/components/BackLink'
import { QaAskForm } from '@/components/QaAskForm'

export default async function NewQaQuestionPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()
  const plugin = await assertPluginEnabled(community.id, 'qa').catch(() => null)
  if (!plugin) notFound()

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={`/c/${community.slug}/qa`} label="问答" />
      </div>
      <h1 className="hc-page-title">提问</h1>
      <QaAskForm
        spaceId={community.id}
        slug={community.slug}
        supportsPublic={community.visibility === 'public'}
      />
    </section>
  )
}

import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { ProgramEditor } from '@/components/ProgramEditor'

export default async function NewProgramPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()
  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()
  const plugin = await assertPluginEnabled(community.id, 'programs').catch(() => null)
  if (!plugin) notFound()

  return (
    <ProgramEditor
      spaceId={community.id}
      slug={community.slug}
      communityName={community.name}
      initialTitle=""
      initialCategory="other"
      initialHtml=""
      hasLive={false}
      hasPending={false}
    />
  )
}

import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { ProgramsPage } from '@/components/ProgramsPage'

/** Community mini-program shelf. The client panel owns the interactive list. */
export default async function ProgramsIndexPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()
  const plugin = await assertPluginEnabled(community.id, 'programs').catch(() => null)
  if (!plugin) notFound()

  return (
    <ProgramsPage
      spaceId={community.id}
      slug={community.slug}
      communityName={community.name}
      communityPublic={community.visibility === 'public'}
      moderator={membership.role === 'owner' || membership.role === 'admin'}
    />
  )
}

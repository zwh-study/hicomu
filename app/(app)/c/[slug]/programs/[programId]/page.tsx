import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { canRunProgram, getProgram, getProgramVersion } from '@/lib/programs'
import { ProgramPlayer } from '@/components/ProgramPlayer'

export default async function ProgramRunPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; programId: string }>
  searchParams: Promise<{ v?: string | string[] }>
}) {
  const user = await requireUser()
  const { slug, programId } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()
  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()
  const plugin = await assertPluginEnabled(community.id, 'programs').catch(() => null)
  if (!plugin) notFound()

  const program = await getProgram(community.id, programId)
  if (!program) notFound()
  const moderator = membership.role === 'owner' || membership.role === 'admin'
  if (!canRunProgram(program, user.username, moderator)) notFound()

  const { v } = await searchParams
  const slot = (Array.isArray(v) ? v[0] : v) === 'pending' ? 'pending' : 'live'
  if (slot === 'pending' && program.owner !== user.username && !moderator) notFound()
  if (slot === 'live' && !program.live && program.owner !== user.username && !moderator) notFound()

  const version = await getProgramVersion(community.id, programId, slot)
  if (!version) notFound()

  return (
    <ProgramPlayer
      spaceId={community.id}
      slug={community.slug}
      communityName={community.name}
      programId={program.id}
      title={version.title}
      slot={slot}
      mine={program.owner === user.username}
    />
  )
}

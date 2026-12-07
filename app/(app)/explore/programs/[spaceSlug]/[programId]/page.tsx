import { notFound } from 'next/navigation'
import { optionalUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { canRunProgram, getProgram, getProgramVersion } from '@/lib/programs'
import { publicProgramReadable } from '@/lib/program-public'
import { ProgramPlayer } from '@/components/ProgramPlayer'

export default async function ExploreProgramRunPage({
  params,
}: {
  params: Promise<{ spaceSlug: string; programId: string }>
}) {
  const user = await optionalUser()
  const { spaceSlug, programId } = await params
  const community = await getCommunityBySlug(spaceSlug)
  if (!community || community.hiddenAt || community.visibility !== 'public') notFound()

  const membership = user ? await getMembership(community.id, user.username) : null
  const plugin = await assertPluginEnabled(community.id, 'programs').catch(() => null)
  if (!plugin) notFound()

  const program = await getProgram(community.id, programId)
  if (!program) notFound()
  if (!membership) {
    if (!(await publicProgramReadable(community.id, program)).ok) notFound()
  }
  const moderator = membership?.role === 'owner' || membership?.role === 'admin'
  if (membership && !canRunProgram(program, user!.username, moderator)) notFound()
  if (!program.live) notFound()

  const version = await getProgramVersion(community.id, programId, 'live')
  if (!version) notFound()

  return (
    <ProgramPlayer
      spaceId={community.id}
      slug={community.slug}
      communityName={community.name}
      programId={program.id}
      title={version.title}
      slot="live"
      mine={Boolean(user && program.owner === user.username)}
      backFallback="/explore/programs"
      backLabel="公开小程序"
      communityHref={`/c/${community.slug}/programs/${program.id}`}
    />
  )
}

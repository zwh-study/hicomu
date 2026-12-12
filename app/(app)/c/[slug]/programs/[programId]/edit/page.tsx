import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership } from '@/lib/communities'
import { assertPluginEnabled } from '@/lib/plugins/host'
import { getProgram } from '@/lib/programs'
import { PROGRAM_DEFAULT_CATEGORY } from '@/lib/program-categories'
import { ProgramEditor } from '@/components/ProgramEditor'

export default async function EditProgramPage({
  params,
}: {
  params: Promise<{ slug: string; programId: string }>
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
  // Only the author edits; moderators review and hide, they do not rewrite someone's code.
  if (!program || program.owner !== user.username) notFound()

  const source = program.pending ?? program.live
  return (
    <ProgramEditor
      spaceId={community.id}
      slug={community.slug}
      communityName={community.name}
      programId={program.id}
      initialTitle={source?.title ?? ''}
      initialCategory={source?.category ?? PROGRAM_DEFAULT_CATEGORY}
      initialHtml={source?.html ?? ''}
      hasLive={Boolean(program.live)}
      hasPending={Boolean(program.pending)}
    />
  )
}

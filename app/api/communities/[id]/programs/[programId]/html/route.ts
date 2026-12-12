import { apiError, json } from '../../../../../../../lib/http'
import { isProgramModerator, programsGate, validProgramId } from '../../../../../../../lib/program-access'
import { canRunProgram, getProgram, getProgramVersion } from '../../../../../../../lib/programs'
import { publicProgramReadable } from '../../../../../../../lib/program-public'

/**
 * The ONLY way HTML leaves the server. It is JSON on purpose: an `text/html` response
 * would turn a user-uploaded file into a first-party document, and its scripts could
 * read this site's cookies. The client puts the body into a sandboxed iframe's `srcdoc`.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; programId: string }> },
) {
  const { id, programId } = await context.params
  if (!validProgramId(programId)) return apiError('not_found', '找不到这一份小程序', 404)

  const url = new URL(request.url)
  const slot = url.searchParams.get('v') === 'pending' ? 'pending' : 'live'

  // A program published to explore runs for any viewer (member, non-member or guest),
  // but only its LIVE version: a pending review is never public.
  const gate = await programsGate(request, id)
  if (!gate.ok) {
    if (slot === 'pending') return gate.response
    const program = await getProgram(id, programId)
    const access = await publicProgramReadable(id, program)
    if (!access.ok) return gate.response
    const version = await getProgramVersion(id, programId, 'live')
    if (!version) return apiError('not_found', '这一份还没有上线', 404)
    return json(
      { title: version.title, html: version.html, canExternal: false, slot: 'live' },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const program = await getProgram(id, programId)
  if (!program) return apiError('not_found', '找不到这一份小程序', 404)

  const moderator = isProgramModerator(gate.membership)
  if (!canRunProgram(program, gate.user.username, moderator)) {
    return apiError('not_found', '找不到这一份小程序', 404)
  }
  if (slot === 'pending' && program.owner !== gate.user.username && !moderator) {
    return apiError('forbidden', '待审核的版本只有作者本人和管理员能看', 403)
  }
  if (slot === 'live' && program.hiddenAt && !moderator && program.owner !== gate.user.username) {
    return apiError('not_found', '这个小程序已被管理员下架', 404)
  }

  const version = await getProgramVersion(id, programId, slot)
  if (!version) {
    return apiError(
      'not_found',
      slot === 'pending' ? '这一份没有待审核的新版本' : '这一份还没有上线',
      404,
    )
  }

  return json(
    {
      title: version.title,
      html: version.html,
      /** External links stay disabled: migration does not carry HC's per-program allowlist. */
      canExternal: false,
      slot,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

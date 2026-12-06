import { apiError, assertSameOrigin, json } from '../../../../../../../lib/http'
import { isProgramModerator, programsGate, validProgramId } from '../../../../../../../lib/program-access'
import {
  getProgram,
  reviewProgram,
  setProgramExplore,
  setProgramHidden,
} from '../../../../../../../lib/programs'
import { appendCommunityAudit } from '../../../../../../../lib/audit'

/** Community owner/admin review queue: approve/reject a pending version, hide/restore a program. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; programId: string }> },
) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }
  const { id, programId } = await context.params
  if (!validProgramId(programId)) return apiError('not_found', '找不到这一份小程序', 404)
  const gate = await programsGate(request, id)
  if (!gate.ok) return gate.response

  const program = await getProgram(id, programId)
  if (!program) return apiError('not_found', '找不到这一份小程序', 404)

  let body: { action?: unknown; reason?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const action = body.action
  const byAuthor = program.owner === gate.user.username
  const moderator = isProgramModerator(gate.membership)

  // Explore publishing is the author's own decision as well as a moderator capability:
  // whoever owns the program may publish it or take it back.
  if (action === 'explore' || action === 'unexplore') {
    if (!byAuthor && !moderator) return apiError('forbidden', '没有权限', 403)
    const explore = action === 'explore'
    // Publishing requires what the explore read path will require — say so now instead of
    // letting the program silently never appear.
    if (explore) {
      if (gate.community.visibility !== 'public') {
        return apiError('not_public_community', '社区要先是公开的，小程序才能开放到探索', 409)
      }
      if (!program.live) return apiError('no_live_version', '小程序还没有上线，先审核通过再说', 409)
      if (program.hiddenAt) return apiError('program_hidden', '小程序已被下架，先恢复再说', 409)
    }
    const updated = await setProgramExplore(id, programId, explore, gate.user.username)
    if (!updated) return apiError('not_found', '找不到这一份小程序', 404)
    await appendCommunityAudit(id, {
      actor: gate.user.username,
      action: explore ? 'program.explore' : 'program.unexplore',
      targetType: 'program',
      targetId: programId,
    })
    return json({ ok: true })
  }

  // Everything else is moderation (review / hide / restore).
  if (!moderator) return apiError('forbidden', '没有权限', 403)

  if (action === 'approve' || action === 'reject') {
    const result = await reviewProgram(
      id,
      programId,
      action,
      gate.user.username,
      typeof body.reason === 'string' ? body.reason : undefined,
    )
    if (!result.ok) return apiError('review_failed', result.error, 400)
    await appendCommunityAudit(id, {
      actor: gate.user.username,
      action: action === 'approve' ? 'program.approve' : 'program.reject',
      targetType: 'program',
      targetId: programId,
    })
    return json({ ok: true })
  }

  if (action === 'hide' || action === 'restore') {
    const updated = await setProgramHidden(id, programId, action === 'hide', gate.user.username)
    if (!updated) return apiError('not_found', '找不到这一份小程序', 404)
    await appendCommunityAudit(id, {
      actor: gate.user.username,
      action: action === 'hide' ? 'program.hide' : 'program.restore',
      targetType: 'program',
      targetId: programId,
    })
    return json({ ok: true })
  }

  return apiError('invalid_input', '不认识这个操作', 400)
}

import { apiError, assertSameOrigin, json } from '../../../../../../../lib/http'
import { isProgramModerator, programsGate, validProgramId } from '../../../../../../../lib/program-access'
import { getProgram, reviewProgram, setProgramHidden } from '../../../../../../../lib/programs'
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
  if (!isProgramModerator(gate.membership)) return apiError('forbidden', '没有权限', 403)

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

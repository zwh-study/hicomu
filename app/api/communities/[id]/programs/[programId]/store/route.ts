import { apiError, assertSameOrigin, json } from '../../../../../../../lib/http'
import { isProgramModerator, programsGate, validProgramId } from '../../../../../../../lib/program-access'
import { canRunProgram, getProgram } from '../../../../../../../lib/programs'
import { applyOps, namespaceOf, usedBytesOf, type DataOps } from '../../../../../../../lib/program-data'
import { PROGRAM_DATA_KEYS_MAX } from '../../../../../../../lib/program-limits'

/** A few KB of JSON wrapping on top of the 1 MB cell limit. */
const MAX_BODY_BYTES = 2 * 1024 * 1024

function capped(request: Request): boolean {
  const length = Number(request.headers.get('content-length') ?? '0')
  return Number.isFinite(length) && length > MAX_BODY_BYTES
}

async function openable(request: Request, id: string, programId: string) {
  if (!validProgramId(programId)) return { ok: false as const, response: apiError('not_found', '找不到这一份小程序', 404) }
  const gate = await programsGate(request, id)
  if (!gate.ok) return { ok: false as const, response: gate.response }
  const program = await getProgram(id, programId)
  if (!program || !canRunProgram(program, gate.user.username, isProgramModerator(gate.membership))) {
    return { ok: false as const, response: apiError('not_found', '找不到这一份小程序', 404) }
  }
  return { ok: true as const, gate, program }
}

/** Personal storage: only the caller's own cell for this one program. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; programId: string }> },
): Promise<Response> {
  const { id, programId } = await context.params
  const opened = await openable(request, id, programId)
  if (!opened.ok) return opened.response

  return json(
    {
      values: await namespaceOf(id, opened.gate.user.username, programId),
      used: await usedBytesOf(id, opened.gate.user.username),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; programId: string }> },
): Promise<Response> {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }
  if (capped(request)) return apiError('too_large', '一次改动太大', 413)

  const { id, programId } = await context.params
  const opened = await openable(request, id, programId)
  if (!opened.ok) return opened.response

  let body: DataOps
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as DataOps
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  if (body.set !== undefined) {
    if (typeof body.set !== 'object' || body.set === null || Array.isArray(body.set)) {
      return apiError('invalid_input', 'set 必须是键值对象', 400)
    }
    if (Object.keys(body.set).length > PROGRAM_DATA_KEYS_MAX) {
      return apiError('invalid_input', '一次改太多键', 400)
    }
  }
  if (body.remove !== undefined) {
    if (!Array.isArray(body.remove) || body.remove.some((key) => typeof key !== 'string')) {
      return apiError('invalid_input', 'remove 必须是键名数组', 400)
    }
  }

  const result = await applyOps(id, opened.gate.user.username, programId, body)
  if (!result.ok) return apiError('invalid_input', result.error, 400)
  return json({ ok: true, used: result.used })
}

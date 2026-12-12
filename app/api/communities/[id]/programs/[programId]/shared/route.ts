import { apiError, assertSameOrigin, json } from '../../../../../../../lib/http'
import { isProgramModerator, programsGate, validProgramId } from '../../../../../../../lib/program-access'
import { canRunProgram, getProgram } from '../../../../../../../lib/programs'
import {
  applySharedOp,
  sharedSnapshotFor,
  sharedUsageFor,
  type SharedOp,
} from '../../../../../../../lib/program-shared'
import {
  PROGRAM_SHARED_KEY_MAX,
  PROGRAM_SHARED_QUOTA_BYTES,
  PROGRAM_SHARED_VALUE_MAX,
  PROGRAM_SHARED_WRITES_PER_MIN,
} from '../../../../../../../lib/program-limits'

/** One write op plus JSON wrapping; values are capped at 4 KB each. */
const MAX_BODY_BYTES = PROGRAM_SHARED_VALUE_MAX * 4 + 8 * 1024

const hits = new Map<string, number[]>()

function tooFast(username: string, programId: string): boolean {
  const key = `${username}\u0000${programId}`
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((ts) => now - ts < 60_000)
  if (recent.length >= PROGRAM_SHARED_WRITES_PER_MIN) {
    hits.set(key, recent)
    return true
  }
  recent.push(now)
  hits.set(key, recent)
  return false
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

/** Snapshot for the sandbox: per-item `mine`, never who wrote it. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; programId: string }> },
) {
  const { id, programId } = await context.params
  const opened = await openable(request, id, programId)
  if (!opened.ok) return opened.response

  const snapshot = await sharedSnapshotFor(id, programId, opened.gate.user.username)
  return json(
    {
      ...snapshot,
      used: await sharedUsageFor(id, opened.program.owner),
      total: PROGRAM_SHARED_QUOTA_BYTES,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; programId: string }> },
) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }
  const length = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return apiError('too_large', '一次提交太大', 413)
  }

  const { id, programId } = await context.params
  const opened = await openable(request, id, programId)
  if (!opened.ok) return opened.response

  let body: {
    op?: unknown
    key?: unknown
    value?: unknown
    entryId?: unknown
    by?: unknown
  }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const opName = typeof body.op === 'string' ? body.op : ''
  if (!['set', 'remove', 'append', 'del', 'inc', 'clear'].includes(opName)) {
    return apiError('invalid_input', '不认识这个操作', 400)
  }
  if (opName === 'clear' && opened.program.owner !== opened.gate.user.username && !isProgramModerator(opened.gate.membership)) {
    return apiError('forbidden', '只有作者本人和管理员能清空共享存储', 403)
  }
  if (opName !== 'clear') {
    if (typeof body.key !== 'string' || body.key === '' || body.key.length > PROGRAM_SHARED_KEY_MAX) {
      return apiError('invalid_input', `key 名最多 ${PROGRAM_SHARED_KEY_MAX} 个字符`, 400)
    }
    if ((opName === 'set' || opName === 'append') && typeof body.value !== 'string') {
      return apiError('invalid_input', '只能存字符串', 400)
    }
    if (opName === 'del' && (typeof body.entryId !== 'string' || body.entryId === '')) {
      return apiError('invalid_input', '要删哪一条？', 400)
    }
    if (opName === 'inc' && (typeof body.by !== 'number' || !Number.isFinite(body.by))) {
      return apiError('invalid_input', '加多少得给个数', 400)
    }
    if (tooFast(opened.gate.user.username, programId)) {
      return apiError(
        'too_fast',
        `发得太快了（每分钟最多 ${PROGRAM_SHARED_WRITES_PER_MIN} 条），歇一下再试`,
        429,
      )
    }
  }

  let op: SharedOp
  switch (opName) {
    case 'set':
      op = { op: 'set', key: body.key as string, value: body.value as string }
      break
    case 'append':
      op = { op: 'append', key: body.key as string, value: body.value as string }
      break
    case 'remove':
      op = { op: 'remove', key: body.key as string }
      break
    case 'del':
      op = { op: 'del', key: body.key as string, id: body.entryId as string }
      break
    case 'inc':
      op = { op: 'inc', key: body.key as string, by: body.by as number }
      break
    default:
      op = { op: 'clear' }
  }

  const result = await applySharedOp(id, programId, opened.gate.user.username, op)
  if (!result.ok) return apiError('shared_failed', result.error, 400)
  return json({ ok: true, data: result.data ?? null, used: result.used, total: result.total })
}

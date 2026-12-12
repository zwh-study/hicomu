import { apiError, assertSameOrigin, json } from '../../../../../lib/http'
import { isProgramModerator, programsGate } from '../../../../../lib/program-access'
import {
  listProgramMetas,
  PROGRAM_MAX_COUNT,
  PROGRAM_MAX_TITLE,
  PROGRAM_QUOTA_BYTES,
  submitProgram,
  type ProgramMeta,
} from '../../../../../lib/programs'
import { applyManualOrder, getSpaceContentOrder } from '../../../../../lib/content-order'
import { PROGRAM_CATEGORIES, PROGRAM_DEFAULT_CATEGORY } from '../../../../../lib/program-categories'
import { loadUsers } from '../../../../../lib/users'
import type { User } from '../../../../../lib/types'

/** Author display fields travel with each list row; anonymity does not exist here. */
function withAuthor(program: ProgramMeta, users: Map<string, User>) {
  const user = users.get(program.owner)
  return {
    ...program,
    ownerName: user?.displayName ?? program.owner,
    ownerColor: user?.avatarColor ?? '#64748b',
    ownerImage: user?.avatarImage ?? null,
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const gate = await programsGate(request, id)
  if (!gate.ok) return gate.response

  const [metas, manualOrder] = await Promise.all([
    listProgramMetas(id),
    getSpaceContentOrder(id, 'programs'),
  ])
  const users = new Map((await loadUsers()).map((user) => [user.username, user] as const))
  const mine = metas
    .filter((program) => program.owner === gate.user.username)
    .sort((a, b) => b.updatedAt - a.updatedAt)
  const visible = applyManualOrder(
    metas
      .filter((program) => program.live && !program.hiddenAt)
      .map((program) => withAuthor(program, users))
      .sort((a, b) => (b.live?.ts ?? 0) - (a.live?.ts ?? 0)),
    manualOrder,
  )
  const moderator = isProgramModerator(gate.membership)

  const mineBytes = mine.reduce(
    (total, program) => total + Math.max(program.live?.bytes ?? 0, program.pending?.bytes ?? 0),
    0,
  )

  return json({
    programs: visible,
    pinnedIds: manualOrder,
    mine,
    pending: moderator
      ? metas.filter((program) => program.pending).map((program) => withAuthor(program, users))
      : [],
    hidden: moderator
      ? metas.filter((program) => program.hiddenAt).map((program) => withAuthor(program, users))
      : [],
    moderator,
    quota: { bytes: PROGRAM_QUOTA_BYTES, used: mineBytes, count: mine.length, maxCount: PROGRAM_MAX_COUNT },
    titleMax: PROGRAM_MAX_TITLE,
    categories: PROGRAM_CATEGORIES,
    defaultCategory: PROGRAM_DEFAULT_CATEGORY,
  })
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }
  const length = Number(request.headers.get('content-length') ?? '0')
  // 1 MB quota + JSON escaping/title wrapping.
  if (Number.isFinite(length) && length > 2 * 1024 * 1024) {
    return apiError('too_large', '文件太大', 413)
  }

  const { id } = await context.params
  const gate = await programsGate(request, id)
  if (!gate.ok) return gate.response

  let body: { id?: unknown; title?: unknown; html?: unknown; category?: unknown }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const result = await submitProgram(id, gate.user.username, body)
  if (!result.ok) return apiError('invalid_program', result.error, 400)
  return json({ ok: true, unchanged: result.unchanged, categoryOnly: result.categoryOnly === true })
}

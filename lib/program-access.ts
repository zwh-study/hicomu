import { getCommunityById, getMembership } from './communities'
import { apiError } from './http'
import { assertPluginEnabled } from './plugins/host'
import { requireUserFromRequest } from './session'
import type { Membership, Space, User } from './types'

/**
 * Shared gate for every mini-program route: signed in, the community exists, the caller
 * is a member, and the `programs` plugin is enabled. A private community stays invisible
 * to outsiders; a non-private one answers "not a member" like every other plugin route.
 */
export type ProgramsGate =
  | { ok: true; community: Space; user: User; membership: Membership }
  | { ok: false; response: Response }

export async function programsGate(request: Request, id: string): Promise<ProgramsGate> {
  let user: User
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return { ok: false, response: apiError('unauthorized', '未登录', 401) }
  }

  const community = await getCommunityById(id)
  if (!community || community.hiddenAt) {
    return { ok: false, response: apiError('not_found', '社区不存在', 404) }
  }
  const membership = await getMembership(id, user.username)
  if (!membership) {
    return {
      ok: false,
      response:
        community.visibility === 'private'
          ? apiError('not_found', '社区不存在', 404)
          : apiError('not_a_member', '不是成员', 403),
    }
  }
  try {
    await assertPluginEnabled(id, 'programs')
  } catch {
    return { ok: false, response: apiError('plugin_disabled', '插件未启用', 404) }
  }
  return { ok: true, community, user, membership }
}

/** Owner/admin are the reviewers; the site admin is not automatically a space moderator. */
export function isProgramModerator(membership: Membership): boolean {
  return membership.role === 'owner' || membership.role === 'admin'
}

const PROGRAM_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/

export function validProgramId(id: string): boolean {
  return PROGRAM_ID_RE.test(id)
}

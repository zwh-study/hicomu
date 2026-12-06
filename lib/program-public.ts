import { getCommunityById } from './communities'
import type { MiniProgram } from './programs'
import type { Space } from './types'

/**
 * Read-time gate for running a mini program from outside its community.
 *
 * A community owner/admin can publish a program to explore (`exploreAt`), but that flag
 * alone never authorizes a read: the community must still be public and visible, and the
 * program must still have a live version and not be hidden. Those checks live here so the
 * explore feed, the run page and the HTML route cannot drift apart.
 */
export interface PublicProgramAccess {
  ok: boolean
  community?: Space
}

export async function publicProgramReadable(
  spaceId: string,
  program: MiniProgram | null,
): Promise<PublicProgramAccess> {
  if (!program || !program.exploreAt) return { ok: false }
  if (program.hiddenAt || !program.live?.html.trim()) return { ok: false }
  const community = await getCommunityById(spaceId)
  if (!community || community.hiddenAt) return { ok: false }
  if (community.visibility !== 'public') return { ok: false }
  return { ok: true, community }
}

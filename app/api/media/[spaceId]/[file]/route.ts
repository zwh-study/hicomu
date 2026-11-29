import { readMedia } from '../../../../../lib/media'
import { userFromRequest } from '../../../../../lib/session'
import { getSpaceById, getMembership } from '../../../../../lib/communities'
import { communityAccess, homeAccess } from '../../../../../lib/visibility'

export async function GET(request: Request, context: { params: Promise<{ spaceId: string; file: string }> }) {
  try {
    // Public spaces' media is part of a public reading surface (探索 for communities,
    // a public home for a home), so an unauthenticated viewer is allowed through the
    // same access check; restricted spaces still answer 404.
    const user = await userFromRequest(request)
    const { spaceId, file } = await context.params
    const space = await getSpaceById(spaceId)
    if (!space || space.hiddenAt) return new Response('Not Found', { status: 404 })

    let canRead: boolean
    let isPublic: boolean
    if (space.kind === 'community') {
      const membership = user ? await getMembership(spaceId, user.username) : null
      const access = communityAccess(user, space, membership)
      // A private community's media is not world-readable, and an unlisted one only opens
      // its join page — no media either way.
      canRead = access === 'member' || access === 'public'
      isPublic = access === 'public'
    } else {
      const access = await homeAccess(space, user)
      canRead = access !== 'none'
      isPublic = access === 'public'
    }
    if (!canRead) return new Response('Not Found', { status: 404 })

    const media = await readMedia(spaceId, file)
    // Copy into a plain Uint8Array over an ArrayBuffer: a Node `Buffer` may technically
    // sit on a SharedArrayBuffer, which `Response`'s BodyInit type does not accept.
    const bytes = new Uint8Array(media.bytes.byteLength)
    bytes.set(media.bytes)
    return new Response(bytes, {
      headers: {
        // `readMedia` derives the MIME from the stored extension; `nosniff` stops the
        // browser from second-guessing it based on bytes.
        'content-type': media.mime,
        'x-content-type-options': 'nosniff',
        // Public-space media may be cached by shared caches; restricted media stays private.
        'cache-control': `${isPublic ? 'public' : 'private'}, max-age=31536000, immutable`,
      },
    })
  } catch {
    return new Response('Not Found', { status: 404 })
  }
}

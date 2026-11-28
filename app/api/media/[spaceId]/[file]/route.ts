import { readMedia } from '../../../../../lib/media'
import { userFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { communityAccess } from '../../../../../lib/visibility'

export async function GET(request: Request, context: { params: Promise<{ spaceId: string; file: string }> }) {
  try {
    // Public communities' media is part of 探索, so an unauthenticated viewer is allowed
    // through the same access check; private/unlisted communities still answer 404.
    const user = await userFromRequest(request)
    const { spaceId, file } = await context.params
    const community = await getCommunityById(spaceId)
    if (!community || community.hiddenAt) return new Response('Not Found', { status: 404 })
    const membership = user ? await getMembership(spaceId, user.username) : null
    const access = communityAccess(user, community, membership)
    // A private community's media is not world-readable, and an unlisted one only opens
    // its join page — no media either way.
    if (access !== 'member' && access !== 'public') return new Response('Not Found', { status: 404 })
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
        // Public-community media may be cached by shared caches; member-only stays private.
        'cache-control': `${access === 'public' ? 'public' : 'private'}, max-age=31536000, immutable`,
      },
    })
  } catch {
    return new Response('Not Found', { status: 404 })
  }
}

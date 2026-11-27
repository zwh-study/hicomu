import { readMedia } from '../../../../../lib/media'
import { requireUserFromRequest } from '../../../../../lib/session'
import { getCommunityById, getMembership } from '../../../../../lib/communities'
import { communityAccess } from '../../../../../lib/visibility'

export async function GET(request: Request, context: { params: Promise<{ communityId: string; file: string }> }) {
  try {
    const user = await requireUserFromRequest(request)
    const { communityId, file } = await context.params
    const community = await getCommunityById(communityId)
    if (!community || community.hiddenAt) return new Response('Not Found', { status: 404 })
    const membership = await getMembership(communityId, user.username)
    const access = communityAccess(user, community, membership)
    // A private community's media is not world-readable, and an unlisted one only opens
    // its join page — no media either way.
    if (access !== 'member' && access !== 'public') return new Response('Not Found', { status: 404 })
    const media = await readMedia(communityId, file)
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
        'cache-control': 'private, max-age=31536000, immutable',
      },
    })
  } catch {
    return new Response('Not Found', { status: 404 })
  }
}

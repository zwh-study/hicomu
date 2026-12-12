import { mediaInfo, readMedia, readMediaSlice } from '../../../../../lib/media'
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
    if (space.kind === 'explore') {
      // The site explore page is public for guests; its uploaded images/music follow it.
      canRead = true
      isPublic = true
    } else if (space.kind === 'community') {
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

    const urlObj = new URL(request.url)
    const wantDownload = urlObj.searchParams.get('download') === '1'
    const cacheControl = `${isPublic ? 'public' : 'private'}, max-age=31536000, immutable`
    const common: Record<string, string> = {
      'x-content-type-options': 'nosniff',
      'accept-ranges': 'bytes',
      // Public-space media may be cached by shared caches; restricted media stays private.
      'cache-control': cacheControl,
      ...(wantDownload ? { 'content-disposition': 'attachment' } : {}),
    }

    // Audio seeking needs `206 Partial Content`; the browser will not keep a whole 20MB
    // track in memory just to jump to the middle. Images still work through this path.
    const range = request.headers.get('range')
    const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
    if (match) {
      const info = await mediaInfo(spaceId, file)
      let start: number
      let end: number
      if (match[1] === '') {
        const suffix = Number(match[2])
        start = Math.max(0, info.size - suffix)
        end = info.size - 1
      } else {
        start = Number(match[1])
        end = match[2] ? Number(match[2]) : info.size - 1
      }
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end < start ||
        start >= info.size
      ) {
        return new Response(null, {
          status: 416,
          headers: { ...common, 'content-range': `bytes */${info.size}` },
        })
      }
      end = Math.min(end, info.size - 1)
      const slice = await readMediaSlice(spaceId, file, start, end - start + 1)
      const bytes = new Uint8Array(slice.byteLength)
      bytes.set(slice)
      return new Response(bytes, {
        status: 206,
        headers: {
          ...common,
          'content-type': info.mime,
          'content-length': String(bytes.byteLength),
          'content-range': `bytes ${start}-${end}/${info.size}`,
        },
      })
    }

    const media = await readMedia(spaceId, file)
    // Copy into a plain Uint8Array over an ArrayBuffer: a Node `Buffer` may technically
    // sit on a SharedArrayBuffer, which `Response`'s BodyInit type does not accept.
    const bytes = new Uint8Array(media.bytes.byteLength)
    bytes.set(media.bytes)
    return new Response(bytes, {
      headers: {
        ...common,
        // `readMedia` derives the MIME from the stored extension; `nosniff` stops the
        // browser from second-guessing it based on bytes.
        'content-type': media.mime,
        ...(!wantDownload && media.mime === 'application/pdf' ? { 'content-disposition': 'inline' } : {}),
      },
    })
  } catch {
    return new Response('Not Found', { status: 404 })
  }
}

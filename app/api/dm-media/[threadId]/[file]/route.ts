import { requireUserFromRequest } from '../../../../../lib/session'
import { listThreads } from '../../../../../lib/dm'
import { readDMMedia } from '../../../../../lib/media'

/**
 * Serve one DM image. Access is participant-only — the same rule as reading the thread
 * itself. Anything else answers 404 so a non-participant cannot probe which threads or
 * files exist.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ threadId: string; file: string }> },
) {
  try {
    const user = await requireUserFromRequest(request)
    const { threadId, file } = await context.params
    const participant = (await listThreads(user.username)).some((thread) => thread.id === threadId)
    if (!participant) return new Response('Not Found', { status: 404 })

    const media = await readDMMedia(threadId, file)
    // Copy into a plain Uint8Array over an ArrayBuffer: a Node `Buffer` may technically
    // sit on a SharedArrayBuffer, which `Response`'s BodyInit type does not accept.
    const bytes = new Uint8Array(media.bytes.byteLength)
    bytes.set(media.bytes)
    return new Response(bytes, {
      headers: {
        'content-type': media.mime,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=31536000, immutable',
      },
    })
  } catch {
    return new Response('Not Found', { status: 404 })
  }
}

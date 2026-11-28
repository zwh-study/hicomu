import { readAvatar } from '../../../../lib/media'

/**
 * Avatars are shown next to public content and in the inbox, so they are readable
 * without a session. The filename is a UUID; nothing sensitive is inside an avatar.
 */
export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  try {
    const { file } = await context.params
    const media = await readAvatar(file)
    const bytes = new Uint8Array(media.bytes.byteLength)
    bytes.set(media.bytes)
    return new Response(bytes, {
      headers: {
        'content-type': media.mime,
        'x-content-type-options': 'nosniff',
        'cache-control': 'public, max-age=31536000, immutable',
      },
    })
  } catch {
    return new Response('Not Found', { status: 404 })
  }
}

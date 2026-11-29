import { promises as fs } from 'node:fs'
import path from 'node:path'
import { appendCommunityAudit } from './audit'
import { getSpaceById } from './communities'
import { id } from './ids'
import { p } from './paths'
import { withLock } from './store'

// Raster only. SVG is deliberately not in this set: it can carry script and would be
// served from our own origin.
const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const MAX_BYTES = 6 * 1024 * 1024
const COMMUNITY_QUOTA_BYTES = 200 * 1024 * 1024

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

// Filenames we hand out are `<uuid>.<ext>`; anything else never touches the filesystem.
const FILE_RE = /^[a-f0-9-]+\.(png|jpg|webp|gif)$/i
const COMMUNITY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const MEDIA_MAX_BYTES = MAX_BYTES
export const COMMUNITY_MEDIA_QUOTA_BYTES = COMMUNITY_QUOTA_BYTES

/**
 * Magic-byte table. The declared MIME is only trusted after the bytes agree with it,
 * so a renamed `.html`/`.svg` cannot be stored and served as an image.
 */
function sniff(bytes: Buffer): string | null {
  // Full 8-byte PNG signature: checking only the 4-byte magic prefix would let a file
  // that begins `89 50 4E 47` and continues as HTML slip through.
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp'
  }
  // Only the two real GIF versions; a bare `GIF` prefix is not a GIF header.
  if (bytes.length >= 6) {
    const header = bytes.toString('ascii', 0, 6)
    if (header === 'GIF87a' || header === 'GIF89a') return 'image/gif'
  }
  return null
}

async function dirSize(dir: string): Promise<number> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    let total = 0
    for (const entry of entries) {
      if (entry.isFile()) total += (await fs.stat(path.join(dir, entry.name))).size
    }
    return total
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0
    throw error
  }
}

/** DM media lives under one directory per thread; the same 200MB ceiling as a community. */
const DM_THREAD_QUOTA_BYTES = 200 * 1024 * 1024
const THREAD_ID_RE = /^[a-f0-9]{32}$/i

/**
 * Validate and store one raster image in `dir`, enforcing the directory quota.
 *
 * The quota check and the write share one lock: two concurrent uploads must not both
 * pass the check and then overshoot the total. `quotaError` is the caller's error code
 * (`community_quota` / `media_quota`) so the API layer can map it to the right status.
 */
async function writeImage(
  dir: string,
  quota: number,
  quotaError: string,
  bytes: Buffer,
  mime: string,
): Promise<string> {
  if (!ALLOWED.has(mime)) throw new Error('unsupported_media')
  if (bytes.length > MAX_BYTES) throw new Error('media_too_large')
  if (sniff(bytes) !== mime) throw new Error('unsupported_media')

  return withLock(dir, async () => {
    const used = await dirSize(dir)
    if (used + bytes.length > quota) throw new Error(quotaError)
    const name = `${id()}.${EXT[mime]}`
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, name), bytes)
    return name
  })
}

export async function saveMedia(input: {
  spaceId: string
  uploader: string
  bytes: Buffer
  mime: string
}): Promise<{ url: string; bytes: number }> {
  // Media belongs to a Space, not specifically to a community: homes use the same
  // directory, quota and URL shape.
  const space = await getSpaceById(input.spaceId)
  if (!space || space.hiddenAt) throw new Error('unknown_community')

  const file = await writeImage(
    p.spaceMedia(input.spaceId),
    COMMUNITY_QUOTA_BYTES,
    'community_quota',
    input.bytes,
    input.mime,
  )

  // Audit failure must not fail the upload: the file is already on disk and counts toward
  // quota, so reporting an error here would make the caller think nothing was stored and
  // invite a retry that double-counts. We deliberately do not roll the file back — an
  // orphaned-but-recorded file is worse than a missing audit row, and the file's existence
  // is the source of truth for quota.
  try {
    await appendCommunityAudit(input.spaceId, {
      actor: input.uploader,
      action: 'media.upload',
      targetType: 'media',
      targetId: file,
      meta: { mime: input.mime, bytes: input.bytes.length },
    })
  } catch (error) {
    console.warn('[media] upload audit failed:', error)
  }

  return { url: `/api/media/${input.spaceId}/${file}`, bytes: input.bytes.length }
}

/**
 * Store one image for a DM thread. The API layer is responsible for checking that the
 * uploader is a participant; this only owns validation, quota and the write.
 */
export async function saveDMMedia(input: {
  threadId: string
  bytes: Buffer
  mime: string
}): Promise<{ url: string; bytes: number }> {
  if (!THREAD_ID_RE.test(input.threadId)) throw new Error('not_found')
  const file = await writeImage(
    p.dmMedia(input.threadId),
    DM_THREAD_QUOTA_BYTES,
    'media_quota',
    input.bytes,
    input.mime,
  )
  return { url: `/api/dm-media/${input.threadId}/${file}`, bytes: input.bytes.length }
}

/** Read one file from a media directory, refusing anything that could escape it. */
async function readImageAt(dir: string, file: string): Promise<{ bytes: Buffer; mime: string }> {
  if (!FILE_RE.test(file)) throw new Error('not_found')
  const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase()
  const mime = MIME_BY_EXT[ext]
  if (!mime) throw new Error('not_found')

  const full = path.join(dir, file)
  // The filename regex already rules out separators; the dirname check is a second lock
  // so the path can never escape the media directory.
  if (path.dirname(full) !== path.dirname(path.join(dir, 'x'))) throw new Error('not_found')

  try {
    const bytes = await fs.readFile(full)
    return { bytes, mime }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'EISDIR') throw new Error('not_found')
    throw error
  }
}

export async function readMedia(spaceId: string, file: string): Promise<{ bytes: Buffer; mime: string }> {
  if (!COMMUNITY_ID_RE.test(spaceId)) throw new Error('not_found')
  return readImageAt(p.spaceMedia(spaceId), file)
}

/**
 * Copy one of a space's images into another space. Personal-asset moves need their own
 * bytes: a URL that points at the source space is unreadable to the destination's
 * viewers, and the source may later be deleted.
 */
export async function copyMediaToSpace(input: {
  fromSpaceId: string
  toSpaceId: string
  uploader: string
  url: string
}): Promise<string> {
  const match = /^\/api\/media\/([^/]+)\/([^/]+)$/.exec(input.url)
  if (
    !match ||
    match[1].toLowerCase() !== input.fromSpaceId.toLowerCase() ||
    !COMMUNITY_ID_RE.test(input.fromSpaceId)
  ) {
    throw new Error('invalid_media')
  }
  const media = await readMedia(input.fromSpaceId, match[2])
  const saved = await saveMedia({
    spaceId: input.toSpaceId,
    uploader: input.uploader,
    bytes: media.bytes,
    mime: media.mime,
  })
  return saved.url
}

export async function readDMMedia(threadId: string, file: string): Promise<{ bytes: Buffer; mime: string }> {
  if (!THREAD_ID_RE.test(threadId)) throw new Error('not_found')
  return readImageAt(p.dmMedia(threadId), file)
}

/** Global profile avatars: one directory, shared by every surface. */
const AVATAR_QUOTA_BYTES = 1024 * 1024 * 1024

export async function saveAvatar(input: {
  bytes: Buffer
  mime: string
}): Promise<{ url: string; bytes: number }> {
  // Avatars are visibly public across the app; the client compresses to ~256KB, the
  // server's 6MB fuse is only a backstop.
  const file = await writeImage(p.avatars(), AVATAR_QUOTA_BYTES, 'avatar_quota', input.bytes, input.mime)
  return { url: `/api/avatars/${file}`, bytes: input.bytes.length }
}

export async function readAvatar(file: string): Promise<{ bytes: Buffer; mime: string }> {
  return readImageAt(p.avatars(), file)
}

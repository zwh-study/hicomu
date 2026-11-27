import { promises as fs } from 'node:fs'
import path from 'node:path'
import { appendCommunityAudit } from './audit'
import { getCommunityById } from './communities'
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

export async function saveMedia(input: {
  communityId: string
  uploader: string
  bytes: Buffer
  mime: string
}): Promise<{ url: string; bytes: number }> {
  if (!ALLOWED.has(input.mime)) throw new Error('unsupported_media')
  if (input.bytes.length > MAX_BYTES) throw new Error('media_too_large')
  if (sniff(input.bytes) !== input.mime) throw new Error('unsupported_media')
  if (!(await getCommunityById(input.communityId))) throw new Error('unknown_community')

  const dir = p.communityMedia(input.communityId)
  // Serialise the quota check and the write so two concurrent uploads cannot both
  // pass the check and then overshoot the community total.
  const file = await withLock(dir, async () => {
    const used = await dirSize(dir)
    if (used + input.bytes.length > COMMUNITY_QUOTA_BYTES) throw new Error('community_quota')
    const name = `${id()}.${EXT[input.mime]}`
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, name), input.bytes)
    return name
  })

  // Audit failure must not fail the upload: the file is already on disk and counts toward
  // quota, so reporting an error here would make the caller think nothing was stored and
  // invite a retry that double-counts. We deliberately do not roll the file back — an
  // orphaned-but-recorded file is worse than a missing audit row, and the file's existence
  // is the source of truth for quota.
  try {
    await appendCommunityAudit(input.communityId, {
      actor: input.uploader,
      action: 'media.upload',
      targetType: 'media',
      targetId: file,
      meta: { mime: input.mime, bytes: input.bytes.length },
    })
  } catch (error) {
    console.warn('[media] upload audit failed:', error)
  }

  return { url: `/api/media/${input.communityId}/${file}`, bytes: input.bytes.length }
}

export async function readMedia(communityId: string, file: string): Promise<{ bytes: Buffer; mime: string }> {
  if (!COMMUNITY_ID_RE.test(communityId)) throw new Error('not_found')
  if (!FILE_RE.test(file)) throw new Error('not_found')
  const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase()
  const mime = MIME_BY_EXT[ext]
  if (!mime) throw new Error('not_found')

  const dir = p.communityMedia(communityId)
  const full = path.join(dir, file)
  // The filename regex already rules out separators; the dirname check is a second lock
  // so the path can never escape the community media directory.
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

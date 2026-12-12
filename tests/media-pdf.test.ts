import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { saveMedia, readMedia } from '../lib/media'
import { createUser } from '../lib/users'
import { ensureHomeForUser } from '../lib/communities'
import { buildPluginCsp } from '../lib/plugin-runtime'

describe('host media upload: PDF & plugin CSP hostOrigin', () => {
  let tmpDir: string
  let prevDataDir: string | undefined

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hicomu-pdf-test-'))
    prevDataDir = process.env.HICOMU_DATA_DIR
    process.env.HICOMU_DATA_DIR = tmpDir
  })

  afterEach(async () => {
    if (prevDataDir === undefined) delete process.env.HICOMU_DATA_DIR
    else process.env.HICOMU_DATA_DIR = prevDataDir
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('stores and reads valid PDF files with %PDF- magic bytes', async () => {
    const user = await createUser({
      username: 'alice',
      displayName: 'Alice',
      password: 'password123',
      avatarColor: '#3b82f6',
    })
    const home = await ensureHomeForUser(user.username, user.displayName)
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'ascii')

    const saved = await saveMedia({
      spaceId: home.id,
      uploader: user.username,
      bytes: pdfBytes,
      mime: 'application/pdf',
    })
    expect(saved.url).toMatch(new RegExp(`^/api/media/${home.id}/[a-f0-9-]+\\.pdf$`))
    expect(saved.bytes).toBe(pdfBytes.length)

    const filename = saved.url.split('/').pop()!
    const loaded = await readMedia(home.id, filename)
    expect(loaded.mime).toBe('application/pdf')
    expect(loaded.bytes.equals(pdfBytes)).toBe(true)
  })

  it('rejects non-PDF bytes disguised as application/pdf', async () => {
    const user = await createUser({
      username: 'bob',
      displayName: 'Bob',
      password: 'password123',
      avatarColor: '#10b981',
    })
    const home = await ensureHomeForUser(user.username, user.displayName)
    await expect(
      saveMedia({
        spaceId: home.id,
        uploader: user.username,
        bytes: Buffer.from('<html><script>alert(1)</script></html>'),
        mime: 'application/pdf',
      }),
    ).rejects.toThrow('unsupported_media')
  })

  it('allows hostOrigin in plugin CSP img-src/media-src/frame-src without relaxing connect-src', () => {
    const csp = buildPluginCsp([], 'http://121.41.230.183:3000')
    expect(csp).toContain("connect-src 'none'")
    expect(csp).toContain('img-src data: blob: https: http://121.41.230.183:3000')
    expect(csp).toContain('media-src data: blob: https: http://121.41.230.183:3000')
    expect(csp).toContain('frame-src http://121.41.230.183:3000')
  })
})

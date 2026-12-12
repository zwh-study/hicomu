import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser, findUser } from '../lib/users'
import { createCommunity } from '../lib/communities'
import {
  MAX_MUSIC_ARTIST,
  MAX_MUSIC_TITLE,
  parseMusicBlockConfig,
} from '../lib/music-block'
import { makeModule, moduleModesFor } from '../lib/portal-modules'
import { parsePortalConfig } from '../lib/portal-config'
import { isAudioMediaUrl } from '../lib/media-url'
import { mediaInfo, readMedia, readMediaSlice, saveMedia } from '../lib/media'
import type { Space } from '../lib/types'

let dir: string
let community: Space

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-music-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  community = await createCommunity({ owner: 'alice', name: 'Music', slug: 'music-test' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

// 12-byte RIFF/WAVE header: enough for the sniff, and the range tests only need bytes.
const WAV = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
])

describe('music block', () => {
  it('parses the track fields and clips their lengths', () => {
    expect(
      parseMusicBlockConfig({ src: ' /api/media/x/a.mp3 ', title: ' 歌名 ', artist: ' 歌手 ' }),
    ).toEqual({ src: '/api/media/x/a.mp3', title: '歌名', artist: '歌手' })
    expect(parseMusicBlockConfig(null)).toEqual({ src: null, title: '', artist: '' })
    expect(parseMusicBlockConfig({ title: 'x'.repeat(200), artist: 'y'.repeat(200) })).toMatchObject({
      title: 'x'.repeat(MAX_MUSIC_TITLE),
      artist: 'y'.repeat(MAX_MUSIC_ARTIST),
    })
  })

  it('is a single-purpose module and appears at most once per space', () => {
    expect(moduleModesFor('music')).toEqual(['music'])
    expect(makeModule({ id: 'music-1', pluginId: 'music' })).toMatchObject({
      mode: 'music',
      config: { src: null, title: '', artist: '' },
    })
    expect(parsePortalConfig({ modules: [{ pluginId: 'music' }] }).modules).toHaveLength(1)
    expect(() =>
      parsePortalConfig({ modules: [{ pluginId: 'music' }, { pluginId: 'music' }] }),
    ).toThrow('invalid_portal')
  })

  it('stores and reads audio through the same space media scope, with a byte range', async () => {
    await findUser('alice')
    const saved = await saveMedia({
      spaceId: community.id,
      uploader: 'alice',
      bytes: WAV,
      mime: 'audio/wav',
    })
    expect(saved.url).toMatch(new RegExp(`^/api/media/${community.id}/[a-f0-9-]+\\.wav$`))
    expect(isAudioMediaUrl(saved.url, community.id)).toBe(true)
    expect(isAudioMediaUrl(saved.url, '00000000-0000-0000-0000-000000000000')).toBe(false)

    const file = saved.url.split('/').pop()!
    const media = await readMedia(community.id, file)
    expect(media.mime).toBe('audio/wav')
    expect(media.bytes.subarray(0, 4).toString('ascii')).toBe('RIFF')

    const info = await mediaInfo(community.id, file)
    expect(info).toMatchObject({ mime: 'audio/wav', size: WAV.length })
    const slice = await readMediaSlice(community.id, file, 8, 4)
    expect(slice.toString('ascii')).toBe('WAVE')
  })

  it('rejects a declared audio type that disagrees with the bytes', async () => {
    await expect(
      saveMedia({ spaceId: community.id, uploader: 'alice', bytes: WAV, mime: 'audio/mpeg' }),
    ).rejects.toThrow('unsupported_media')
  })
})

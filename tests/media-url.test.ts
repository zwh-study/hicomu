import { describe, expect, it } from 'vitest'
import {
  isCommunityMediaUrl,
  isThreadMediaUrl,
  normaliseChatMedia,
} from '../lib/media-url'

const COMMUNITY = 'f4a5f316-0fed-4ef9-bf42-a67657eb0447'
const OTHER_COMMUNITY = '11111111-2222-3333-4444-555555555555'
const THREAD = 'f73c96db5529567f3bfecfc6d8011e36'
const OTHER_THREAD = '0123456789abcdef0123456789abcdef'
const FILE = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png'

describe('community media URLs', () => {
  it('accepts a URL for this community', () => {
    expect(isCommunityMediaUrl(`/api/media/${COMMUNITY}/${FILE}`, COMMUNITY)).toBe(true)
  })

  it('rejects another community, foreign hosts, and non-raster files', () => {
    expect(isCommunityMediaUrl(`/api/media/${OTHER_COMMUNITY}/${FILE}`, COMMUNITY)).toBe(false)
    expect(isCommunityMediaUrl(`https://example.com/api/media/${COMMUNITY}/${FILE}`, COMMUNITY)).toBe(false)
    expect(isCommunityMediaUrl(`/api/media/${COMMUNITY}/evil.svg`, COMMUNITY)).toBe(false)
    expect(isCommunityMediaUrl(`/api/media/${COMMUNITY}/../x.png`, COMMUNITY)).toBe(false)
    expect(isCommunityMediaUrl(42, COMMUNITY)).toBe(false)
  })
})

describe('DM media URLs', () => {
  it('accepts a URL for this thread', () => {
    expect(isThreadMediaUrl(`/api/dm-media/${THREAD}/${FILE}`, THREAD)).toBe(true)
  })

  it('rejects another thread and foreign shapes', () => {
    expect(isThreadMediaUrl(`/api/dm-media/${OTHER_THREAD}/${FILE}`, THREAD)).toBe(false)
    expect(isThreadMediaUrl(`/api/media/${THREAD}/${FILE}`, THREAD)).toBe(false)
    expect(isThreadMediaUrl(`/api/dm-media/${THREAD}/x.gif/../a.png`, THREAD)).toBe(false)
    expect(isThreadMediaUrl(undefined, THREAD)).toBe(false)
  })
})

describe('normaliseChatMedia', () => {
  it('treats missing media as no images', () => {
    expect(normaliseChatMedia(undefined)).toEqual([])
    expect(normaliseChatMedia(null)).toEqual([])
  })

  it('deduplicates repeated URLs', () => {
    expect(normaliseChatMedia(['a', 'b', 'a'])).toEqual(['a', 'b'])
  })

  it('rejects malformed shapes', () => {
    expect(normaliseChatMedia('a.png')).toBeNull()
    expect(normaliseChatMedia([1, 2])).toBeNull()
    expect(normaliseChatMedia([null])).toBeNull()
  })
})

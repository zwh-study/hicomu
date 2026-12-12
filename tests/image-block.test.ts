import { describe, expect, it } from 'vitest'
import { MAX_IMAGE_ALT, MAX_IMAGE_CAPTION, parseImageBlockConfig } from '../lib/image-block'
import { makeModule, moduleModesFor } from '../lib/portal-modules'

describe('image block config', () => {
  it('normalizes the image config', () => {
    expect(
      parseImageBlockConfig({
        src: '  /api/media/abc/def.png ',
        alt: '  图  ',
        caption: '  说明  ',
      }),
    ).toEqual({
      src: '/api/media/abc/def.png',
      alt: '图',
      caption: '说明',
    })
    expect(parseImageBlockConfig({})).toEqual({ src: null, alt: '', caption: '' })
  })

  it('clamps text and rejects an empty/oversized src', () => {
    const config = parseImageBlockConfig({
      src: 'x'.repeat(501),
      alt: 'a'.repeat(MAX_IMAGE_ALT + 1),
      caption: 'b'.repeat(MAX_IMAGE_CAPTION + 1),
    })
    expect(config.src).toBeNull()
    expect(config.alt).toHaveLength(MAX_IMAGE_ALT)
    expect(config.caption).toHaveLength(MAX_IMAGE_CAPTION)
  })

  it('is a fixed image module', () => {
    expect(moduleModesFor('image-block')).toEqual(['image'])
    expect(makeModule({ id: 'img', pluginId: 'image-block' })).toMatchObject({
      mode: 'image',
      config: { src: null, alt: '', caption: '' },
    })
  })
})

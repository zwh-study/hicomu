import { describe, expect, it } from 'vitest'
import {
  MAX_TEXT_BLOCK_LENGTH,
  parseTextBlockConfig,
  textBlockText,
} from '../lib/text-block'

describe('text block config', () => {
  it('normalizes line endings and trims the outside', () => {
    expect(parseTextBlockConfig({ text: '  第一行\r\n第二行  ' })).toEqual({
      text: '第一行\n第二行',
      align: 'left',
      size: 15,
      color: null,
    })
    expect(parseTextBlockConfig({ text: '' })).toEqual({
      text: '',
      align: 'left',
      size: 15,
      color: null,
    })
  })

  it('accepts alignment, size and #RRGGBB colour, ignoring anything else', () => {
    expect(
      parseTextBlockConfig({ text: '居中', align: 'center', size: 24, color: '#ff5500' }),
    ).toEqual({ text: '居中', align: 'center', size: 24, color: '#ff5500' })
    expect(
      parseTextBlockConfig({ text: 'x', align: 'justify', size: 999, color: 'red' }),
    ).toEqual({ text: 'x', align: 'left', size: 40, color: null })
    expect(
      parseTextBlockConfig({ text: 'x', size: 1 }),
    ).toEqual({ text: 'x', align: 'left', size: 12, color: null })
  })

  it('rejects malformed shapes and over-long text', () => {
    expect(() => parseTextBlockConfig(null)).toThrow('invalid_config')
    expect(() => parseTextBlockConfig([])).toThrow('invalid_config')
    expect(() => parseTextBlockConfig({ text: 1 })).toThrow('invalid_config')
    expect(() => parseTextBlockConfig({ text: 'x'.repeat(MAX_TEXT_BLOCK_LENGTH + 1) })).toThrow(
      'text_too_long',
    )
  })

  it('reads a malformed saved config as an empty block instead of throwing', () => {
    expect(textBlockText(undefined)).toBe('')
    expect(textBlockText({ text: 42 })).toBe('')
    expect(textBlockText({ text: '你好' })).toBe('你好')
  })
})

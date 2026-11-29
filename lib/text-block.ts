/**
 * The `text-block` plugin is config, not content: each module instance owns one
 * owner-edited string and a tiny style sheet. There are no rows, no author and no
 * visibility of its own — the block is exactly as visible as its Space.
 */

export const TEXT_BLOCK_PLUGIN_ID = 'text-block'
export const MAX_TEXT_BLOCK_LENGTH = 5000
export const TEXT_BLOCK_ALIGNS = ['left', 'center', 'right'] as const
export const MIN_TEXT_BLOCK_SIZE = 12
export const MAX_TEXT_BLOCK_SIZE = 40
/** Presets for the settings select; the validator accepts any integer in the range. */
export const TEXT_BLOCK_SIZES = [12, 14, 15, 16, 18, 20, 24, 28, 32, 40] as const

export type TextBlockAlign = (typeof TEXT_BLOCK_ALIGNS)[number]

export interface TextBlockConfig {
  text: string
  align: TextBlockAlign
  /** Body text size in px. */
  size: number
  /** Text colour as #RRGGBB; null inherits the theme. */
  color: string | null
}

export const DEFAULT_TEXT_BLOCK_CONFIG: TextBlockConfig = {
  text: '',
  align: 'left',
  size: 15,
  color: null,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Strict parser for one module instance. Text keeps internal line breaks (they are what
 * makes a fixed block readable) but loses outer whitespace. An empty string is allowed:
 * it hides the block from readers while leaving the edit affordance for the editor.
 */
export function parseTextBlockConfig(raw: unknown): TextBlockConfig {
  if (!isRecord(raw)) throw new Error('invalid_config')
  const text = raw.text
  if (typeof text !== 'string') throw new Error('invalid_config')
  const normalized = text.replace(/\r\n/g, '\n').trim()
  if ([...normalized].length > MAX_TEXT_BLOCK_LENGTH) throw new Error('text_too_long')

  const align = TEXT_BLOCK_ALIGNS.includes(raw.align as TextBlockAlign)
    ? (raw.align as TextBlockAlign)
    : 'left'
  const rawSize = typeof raw.size === 'number' && Number.isFinite(raw.size) ? Math.round(raw.size) : 15
  const size = Math.max(MIN_TEXT_BLOCK_SIZE, Math.min(MAX_TEXT_BLOCK_SIZE, rawSize))
  const color = typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : null
  return { text: normalized, align, size, color }
}

/** Tolerant read for render paths: a malformed saved config renders as an empty block. */
export function textBlockConfig(raw: unknown): TextBlockConfig {
  try {
    return parseTextBlockConfig(raw)
  } catch {
    return DEFAULT_TEXT_BLOCK_CONFIG
  }
}

export function textBlockText(raw: unknown): string {
  return textBlockConfig(raw).text
}

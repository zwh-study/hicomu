/** The `image-block` plugin is config, not content: one uploaded image per instance. */

export const IMAGE_BLOCK_PLUGIN_ID = 'image-block'
export const MAX_IMAGE_ALT = 200
export const MAX_IMAGE_CAPTION = 500

export interface ImageBlockConfig {
  /** Space-local `/api/media/<spaceId>/<file>` URL, or null when empty. */
  src: string | null
  alt: string
  caption: string
}

export const DEFAULT_IMAGE_BLOCK_CONFIG: ImageBlockConfig = {
  src: null,
  alt: '',
  caption: '',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseImageBlockConfig(raw: unknown): ImageBlockConfig {
  if (!isRecord(raw)) return DEFAULT_IMAGE_BLOCK_CONFIG
  const src =
    typeof raw.src === 'string' && raw.src.trim() && raw.src.length <= 500
      ? raw.src.trim()
      : null
  return {
    src,
    alt: typeof raw.alt === 'string' ? raw.alt.trim().slice(0, MAX_IMAGE_ALT) : '',
    caption: typeof raw.caption === 'string' ? raw.caption.trim().slice(0, MAX_IMAGE_CAPTION) : '',
  }
}

export function imageBlockConfig(raw: unknown): ImageBlockConfig {
  return parseImageBlockConfig(raw)
}

/**
 * Client-side chat image compression (zero dependencies, canvas based).
 *
 * Chat allows up to nine images per message, so each one has to be small: the server
 * also has a 6MB per-file fuse, and a phone camera JPEG is routinely larger than that
 * — and looks no better in a 240px bubble. The budget follows HC's chat tier: small
 * files pass through untouched, larger ones are resized (before quality is lowered,
 * which looks much better at the same byte count) and re-encoded as JPEG.
 *
 * GIFs are passed through: decoding and re-encoding a GIF through a canvas would keep
 * one frame and silently kill the animation.
 */

export interface ImageBudget {
  /** Files at/below this size upload as-is. */
  passthroughBytes: number
  /** Re-encoded output target. */
  targetBytes: number
  /** Long-edge ceiling. */
  maxDim: number
  /** Long-edge floor: below this, start lowering quality instead. */
  minDim: number
  /** Quality floor — do not lower further, shrink instead. */
  minQuality: number
}

export const CHAT_IMAGE_BUDGET: ImageBudget = {
  passthroughBytes: 640 * 1024,
  targetBytes: 1024 * 1024,
  maxDim: 2560,
  minDim: 720,
  minQuality: 0.6,
}

/** Profile avatars are shown at 34-48px; 512px is already generous. */
export const AVATAR_IMAGE_BUDGET: ImageBudget = {
  passthroughBytes: 96 * 1024,
  targetBytes: 256 * 1024,
  maxDim: 512,
  minDim: 128,
  minQuality: 0.6,
}

/** Mirrors `MAX_BYTES` in `lib/media.ts`; the server remains the authority. */
export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024

const START_QUALITY = 0.85
const DIM_STEP = 0.75
const QUALITY_STEP = 0.1
const MAX_PASSES = 12

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

/**
 * The next knob to turn. Shrink first, then lower quality: at the same byte count a
 * slightly smaller sharp image beats a full-size noisy one.
 *
 * Pure so the decision can be tested without a canvas.
 */
export function nextCompressionStep(
  maxDim: number,
  quality: number,
  budget: ImageBudget = CHAT_IMAGE_BUDGET,
): { maxDim: number; quality: number } | null {
  if (maxDim > budget.minDim) {
    return { maxDim: Math.max(budget.minDim, Math.round(maxDim * DIM_STEP)), quality }
  }
  if (quality > budget.minQuality) {
    // Clamp to the floor: 0.65 - 0.1 must not slip under 0.6.
    const lower = Math.max(budget.minQuality, Math.round((quality - QUALITY_STEP) * 100) / 100)
    return { maxDim, quality: lower }
  }
  return null
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('unsupported'))
    image.src = src
  })
}

function drawToBlob(image: HTMLImageElement, maxDim: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, maxDim / Math.max(image.naturalWidth, image.naturalHeight))
  const width = Math.max(1, Math.round(image.naturalWidth * scale))
  const height = Math.max(1, Math.round(image.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('unsupported')
  // JPEG has no alpha; paint white first so transparent regions do not turn black.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('unsupported'))),
      'image/jpeg',
      quality,
    )
  })
}

/**
 * Turn a picked file into something small enough to upload. Throws:
 *   · `unsupported` — not a raster image this browser can decode;
 *   · `too_large`   — still over the server's 6MB fuse after compression (or a huge GIF).
 */
async function compressToFile(file: File, budget: ImageBudget, outputName: string): Promise<File> {
  if (!ALLOWED_TYPES.has(file.type)) throw new Error('unsupported')

  if (file.type === 'image/gif') {
    if (file.size > MAX_UPLOAD_BYTES) throw new Error('too_large')
    return file
  }

  if (file.size <= budget.passthroughBytes) return file

  const url = URL.createObjectURL(file)
  try {
    const image = await loadImage(url)
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('unsupported')

    let maxDim = Math.min(budget.maxDim, Math.max(image.naturalWidth, image.naturalHeight))
    let quality = START_QUALITY
    let blob = await drawToBlob(image, maxDim, quality)

    for (let pass = 0; pass < MAX_PASSES && blob.size > budget.targetBytes; pass++) {
      const next = nextCompressionStep(maxDim, quality, budget)
      if (!next) break
      maxDim = next.maxDim
      quality = next.quality
      blob = await drawToBlob(image, maxDim, quality)
    }

    if (blob.size > MAX_UPLOAD_BYTES) throw new Error('too_large')
    return new File([blob], outputName, { type: 'image/jpeg' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function compressChatImage(file: File): Promise<File> {
  return compressToFile(file, CHAT_IMAGE_BUDGET, 'image.jpg')
}

/**
 * Blog/Q&A content images use the chat budget: content is shown much larger than an
 * avatar but the same 2560px / 1MB ceiling is already generous for a full-width article.
 * Reusing one budget keeps quality and storage behaviour predictable; the avatar budget
 * (512px) would visibly soften article images.
 */
export function compressContentImage(file: File): Promise<File> {
  return compressToFile(file, CHAT_IMAGE_BUDGET, 'image.jpg')
}

export function compressAvatarImage(file: File): Promise<File> {
  return compressToFile(file, AVATAR_IMAGE_BUDGET, 'avatar.jpg')
}

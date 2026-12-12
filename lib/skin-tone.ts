import type { SpaceKind, SpaceSkinConfig } from './types'

/**
 * Resolve how a space's skin & backdrop harmonize with the visitor's global light/dark
 * preference. Guarantees that whenever a space is immersed (custom skin or dynamic
 * backdrop), there is ALWAYS a matching solid base color behind it so a transparent
 * backdrop (e.g. white stars on transparent canvas) can NEVER bleed through to a stark
 * white page with invisible white text.
 */

function srgbToLinear(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b)
}

function extractColorLuminances(css: string): number[] {
  const out: number[] = []
  const hexRe = /#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g
  let m: RegExpExecArray | null
  while ((m = hexRe.exec(css)) !== null) {
    const raw = m[1]
    const hex = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw
    const r = Number.parseInt(hex.slice(0, 2), 16)
    const g = Number.parseInt(hex.slice(2, 4), 16)
    const b = Number.parseInt(hex.slice(4, 6), 16)
    out.push(relativeLuminance(r, g, b))
  }
  const rgbRe = /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/gi
  while ((m = rgbRe.exec(css)) !== null) {
    out.push(
      relativeLuminance(
        Math.min(255, Number(m[1])),
        Math.min(255, Number(m[2])),
        Math.min(255, Number(m[3])),
      ),
    )
  }
  return out
}

export function inferGradientTone(css: string | null | undefined): 'light' | 'dark' | null {
  if (!css) return null
  const lums = extractColorLuminances(css)
  if (lums.length === 0) return null
  const avg = lums.reduce((a, b) => a + b, 0) / lums.length
  return avg < 0.42 ? 'dark' : 'light'
}

export function inferSkinTone(
  skin: SpaceSkinConfig | null | undefined,
  hasBackdrop: boolean,
): 'light' | 'dark' | null {
  if (skin?.tone === 'light' || skin?.tone === 'dark') {
    return skin.tone
  }
  const gradTone = inferGradientTone(skin?.bgGradient)
  if (gradTone) return gradTone
  if (hasBackdrop) return 'dark'
  return null
}

export interface ResolvedSpaceVisual {
  tone: 'light' | 'dark' | null
  /** Solid fallback color behind any gradient or transparent dynamic backdrop. */
  baseBgColor: string | null
  bgGradient: string | null
  bgImage: string | null
  /** True when dimming a light-only background for a dark-mode visitor. */
  dimForDark: boolean
}

const DARK_BASE = '#090d16'
const LIGHT_BASE = '#f7f8fa'

export function resolveSpaceVisual(input: {
  skin: SpaceSkinConfig | null | undefined
  hasBackdrop: boolean
  spaceKind: SpaceKind
  userTheme: 'light' | 'dark'
}): ResolvedSpaceVisual {
  const { skin, hasBackdrop, userTheme } = input
  const explicitTone = skin?.tone === 'light' || skin?.tone === 'dark' ? skin.tone : null

  const hasLightSkin = Boolean(skin?.bgImage || skin?.bgGradient)
  const hasDarkSkin = Boolean(skin?.bgImageDark || skin?.bgGradientDark)

  // 1. Explicit forced dark atmosphere for every visitor
  if (explicitTone === 'dark') {
    const useDarkAsset = hasDarkSkin
    const useLightAsset = !useDarkAsset && hasLightSkin
    const dim = useLightAsset && inferGradientTone(skin?.bgGradient) === 'light'
    return {
      tone: 'dark',
      baseBgColor: DARK_BASE,
      bgImage: useDarkAsset ? (skin?.bgImageDark ?? null) : useLightAsset ? (skin?.bgImage ?? null) : null,
      bgGradient: useDarkAsset
        ? (skin?.bgGradientDark ?? null)
        : useLightAsset
          ? (skin?.bgGradient ?? null)
          : null,
      dimForDark: dim,
    }
  }

  // 2. Explicit forced light atmosphere for every visitor
  if (explicitTone === 'light') {
    return {
      tone: 'light',
      baseBgColor: LIGHT_BASE,
      bgImage: skin?.bgImage ?? null,
      bgGradient: skin?.bgGradient ?? null,
      dimForDark: false,
    }
  }

  // 3. Auto mode: adapt to visitor's light / dark setting cleanly
  if (userTheme === 'dark') {
    if (hasDarkSkin) {
      return {
        tone: 'dark',
        baseBgColor: DARK_BASE,
        bgImage: skin?.bgImageDark ?? null,
        bgGradient: skin?.bgGradientDark ?? null,
        dimForDark: false,
      }
    }
    if (hasLightSkin) {
      const gradTone = inferGradientTone(skin?.bgGradient)
      return {
        tone: 'dark',
        baseBgColor: DARK_BASE,
        bgImage: skin?.bgImage ?? null,
        bgGradient: skin?.bgGradient ?? null,
        dimForDark: gradTone !== 'dark',
      }
    }
    if (hasBackdrop) {
      return {
        tone: 'dark',
        baseBgColor: DARK_BASE,
        bgImage: null,
        bgGradient: null,
        dimForDark: false,
      }
    }
    return { tone: null, baseBgColor: null, bgImage: null, bgGradient: null, dimForDark: false }
  }

  // Visitor is in light mode (auto)
  if (hasLightSkin) {
    const gradTone = inferGradientTone(skin?.bgGradient)
    const tone: 'light' | 'dark' = gradTone === 'dark' ? 'dark' : 'light'
    return {
      tone,
      baseBgColor: tone === 'dark' ? DARK_BASE : LIGHT_BASE,
      bgImage: skin?.bgImage ?? null,
      bgGradient: skin?.bgGradient ?? null,
      dimForDark: false,
    }
  }

  // No light skin configured, but dynamic backdrop is active in auto mode:
  // follow the visitor's light theme with a clean light base so dual-theme backdrops
  // receive `light` in daytime and `dark` at night.
  if (hasBackdrop) {
    return {
      tone: 'light',
      baseBgColor: LIGHT_BASE,
      bgImage: null,
      bgGradient: null,
      dimForDark: false,
    }
  }

  // Only dark skin was configured (no light skin and no backdrop) -> let light visitor enjoy clean default light!
  return { tone: null, baseBgColor: null, bgImage: null, bgGradient: null, dimForDark: false }
}

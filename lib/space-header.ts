/** Style/config rules for the `space-header` module (community and home identity). */

export const SPACE_HEADER_PLUGIN_ID = 'space-header'
export const SPACE_HEADER_STYLES = ['hero', 'hc', 'compact'] as const

export type SpaceHeaderStyle = (typeof SPACE_HEADER_STYLES)[number]

export interface SpaceHeaderConfig {
  style: SpaceHeaderStyle
  showIntro: boolean
  showMemberCount: boolean
  showCompose: boolean
}

export const DEFAULT_SPACE_HEADER_CONFIG: SpaceHeaderConfig = {
  style: 'hero',
  showIntro: true,
  showMemberCount: true,
  showCompose: true,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseSpaceHeaderConfig(raw: unknown): SpaceHeaderConfig {
  if (!isRecord(raw)) return DEFAULT_SPACE_HEADER_CONFIG
  return {
    style: SPACE_HEADER_STYLES.includes(raw.style as SpaceHeaderStyle)
      ? (raw.style as SpaceHeaderStyle)
      : 'hero',
    showIntro: raw.showIntro !== false,
    showMemberCount: raw.showMemberCount !== false,
    showCompose: raw.showCompose !== false,
  }
}

export function spaceHeaderConfig(raw: unknown): SpaceHeaderConfig {
  return parseSpaceHeaderConfig(raw)
}

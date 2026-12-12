/** The `music` plugin is config, not content: one uploaded track per space. */

export const MUSIC_BLOCK_PLUGIN_ID = 'music'
export const MAX_MUSIC_TITLE = 80
export const MAX_MUSIC_ARTIST = 80

export interface MusicBlockConfig {
  /** Space-local `/api/media/<spaceId>/<file>` audio URL, or null when empty. */
  src: string | null
  title: string
  artist: string
}

export const DEFAULT_MUSIC_BLOCK_CONFIG: MusicBlockConfig = {
  src: null,
  title: '',
  artist: '',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseMusicBlockConfig(raw: unknown): MusicBlockConfig {
  if (!isRecord(raw)) return DEFAULT_MUSIC_BLOCK_CONFIG
  const src =
    typeof raw.src === 'string' && raw.src.trim() && raw.src.length <= 500
      ? raw.src.trim()
      : null
  return {
    src,
    title: typeof raw.title === 'string' ? raw.title.trim().slice(0, MAX_MUSIC_TITLE) : '',
    artist: typeof raw.artist === 'string' ? raw.artist.trim().slice(0, MAX_MUSIC_ARTIST) : '',
  }
}

export function musicBlockConfig(raw: unknown): MusicBlockConfig {
  return parseMusicBlockConfig(raw)
}

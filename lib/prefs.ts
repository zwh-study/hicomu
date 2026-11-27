import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import type { PrefDensity, Prefs, PrefTheme } from './types'

type PrefsFile = { prefs: Record<string, Prefs> }

const THEMES: PrefTheme[] = ['system', 'light', 'dark']
const DENSITIES: PrefDensity[] = ['comfortable', 'compact']
const DEFAULT: Prefs = { theme: 'system', density: 'comfortable', perCommunity: {} }

export type PrefsPatch = Partial<Pick<Prefs, 'theme' | 'density'>> & {
  perCommunity?: Prefs['perCommunity']
}

function freshDefault(): Prefs {
  return { ...DEFAULT, perCommunity: {} }
}

async function load(): Promise<PrefsFile> {
  return readJson<PrefsFile>(p.prefs(), { prefs: {} })
}

function validatePatch(patch: PrefsPatch): void {
  if (patch.theme !== undefined && !THEMES.includes(patch.theme)) throw new Error('invalid_prefs')
  if (patch.density !== undefined && !DENSITIES.includes(patch.density)) throw new Error('invalid_prefs')
  if (patch.perCommunity !== undefined) {
    const map = patch.perCommunity
    if (typeof map !== 'object' || map === null || Array.isArray(map)) throw new Error('invalid_prefs')
    for (const entry of Object.values(map)) {
      if (typeof entry !== 'object' || entry === null) throw new Error('invalid_prefs')
      if (entry.theme !== undefined && !THEMES.includes(entry.theme)) throw new Error('invalid_prefs')
      if (entry.density !== undefined && !DENSITIES.includes(entry.density)) throw new Error('invalid_prefs')
      if (
        entry.hiddenModules !== undefined &&
        (!Array.isArray(entry.hiddenModules) || entry.hiddenModules.some((item) => typeof item !== 'string'))
      ) {
        throw new Error('invalid_prefs')
      }
    }
  }
}

export async function getPrefs(username: string): Promise<Prefs> {
  return (await load()).prefs[username] ?? freshDefault()
}

export async function updatePrefs(username: string, patch: PrefsPatch): Promise<Prefs> {
  validatePatch(patch)
  return withLock(p.prefs(), async () => {
    const data = await load()
    const current = data.prefs[username] ?? freshDefault()
    const next: Prefs = {
      theme: patch.theme ?? current.theme,
      density: patch.density ?? current.density,
      perCommunity: patch.perCommunity ?? current.perCommunity,
    }
    data.prefs[username] = next
    await writeJsonAtomic(p.prefs(), data)
    return next
  })
}

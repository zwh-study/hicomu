/**
 * How far inside the app a tab currently is.
 *
 * Used by BackLink to decide "go back" vs "go to the fallback page". It is a counter in
 * sessionStorage, NOT `history.length`, because a tab opened from `about:blank` reports a
 * length of 2 while having nothing of ours behind it — going back there lands the user
 * on a blank page.
 *
 * Incremented on USER NAVIGATION only (a click on an in-app link). It must not be bumped
 * when a page renders: Next prefetches neighbouring routes, so a render-time increment
 * counts pages the user never visited and makes the first Back press overshoot.
 */
const KEY = 'hc-nav-depth'

export function readNavDepth(): number {
  try {
    return Number(window.sessionStorage.getItem(KEY) ?? '0') || 0
  } catch {
    return 0
  }
}

export function writeNavDepth(value: number): void {
  try {
    window.sessionStorage.setItem(KEY, String(Math.max(0, value)))
  } catch {
    // Storage unavailable: behaving as depth 0 (always fall back) is the safe failure.
  }
}

export function bumpNavDepth(): number {
  const next = readNavDepth() + 1
  writeNavDepth(next)
  return next
}

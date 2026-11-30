/** Client-safe helpers shared by the shelf, the full list and the portal module. */

export function programTileColor(title: string): string {
  let hash = 0
  for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) >>> 0
  return `hsl(${hash % 360} 52% 52%)`
}

export function programIconText(title: string): string {
  const trimmed = title.trim()
  return trimmed.length > 2 ? trimmed.slice(0, 2) : trimmed
}

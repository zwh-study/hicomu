/** How long a run of messages from the same person can stay visually grouped. */
export const CHAT_GROUP_GAP_MS = 5 * 60 * 1000

function sameDay(a: number, b: number): boolean {
  const left = new Date(a)
  const right = new Date(b)
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

/**
 * A message is "grouped" when it directly follows another from the same sender, on the
 * same day, within five minutes. The UI then hides the repeated avatar and nickname
 * (HC's conversation style) while keeping the avatar column's width.
 */
export function isGroupedMessage(
  previous: { from: string; ts: number; legacyFrom?: string } | undefined,
  current: { from: string; ts: number; legacyFrom?: string },
): boolean {
  if (!previous) return false
  return (
    // Imported messages share the archive account; group by the legacy display name.
    (previous.legacyFrom ?? previous.from) === (current.legacyFrom ?? current.from) &&
    sameDay(previous.ts, current.ts) &&
    current.ts - previous.ts <= CHAT_GROUP_GAP_MS
  )
}

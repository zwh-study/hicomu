export type JumpData = {
  where: 'above' | 'below'
  kind: 'unread' | 'mention'
  label: string
  messageId: string
}

/**
 * The small "N 条未读 / @了你" chips HC shows at the top and bottom of a conversation
 * when you are reading in the middle of a backlog. They appear ONLY when there are
 * messages outside the current position, never as a permanent strip over the composer.
 *
 * Counting lives in `lib/chat-position.ts`; this component only renders.
 */
export function JumpBar({
  data,
  onJump,
}: {
  data: JumpData[]
  onJump: (messageId: string) => void
}) {
  const above = data.filter((d) => d.where === 'above').slice(-1)
  const below = data.filter((d) => d.where === 'below').slice(0, 1)

  return (
    <>
      {above.map((d) => (
        <button
          key={`a-${d.messageId}`}
          type="button"
          className={d.kind === 'mention' ? 'hc-jump hc-jump-above hc-jump-mention' : 'hc-jump hc-jump-above'}
          onClick={() => onJump(d.messageId)}
        >
          {/* A mention label already carries its own "@你" — do not prefix it twice. */}
          {d.kind === 'mention' ? null : '↑ '}{d.label}
        </button>
      ))}
      {below.map((d) => (
        <button
          key={`b-${d.messageId}`}
          type="button"
          className={d.kind === 'mention' ? 'hc-jump hc-jump-below hc-jump-mention' : 'hc-jump hc-jump-below'}
          onClick={() => onJump(d.messageId)}
        >
          {d.kind === 'mention' ? null : '↓ '}{d.label}
        </button>
      ))}
    </>
  )
}

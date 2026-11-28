'use client'

import type { DMMessage } from '@/lib/types'

export type JumpData = {
  where: 'above' | 'below'
  kind: 'unread' | 'mention'
  label: string
  messageId: string
}

/**
 * The small "N 条未读 / @了你" chips HC shows at the top and bottom of a conversation
 * when you are reading in the middle of a backlog. They appear ONLY when there are
 * messages outside the viewport, never as a permanent strip over the composer.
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
          {d.kind === 'mention' ? '@ ' : '↑ '}{d.label}
        </button>
      ))}
      {below.map((d) => (
        <button
          key={`b-${d.messageId}`}
          type="button"
          className={d.kind === 'mention' ? 'hc-jump hc-jump-below hc-jump-mention' : 'hc-jump hc-jump-below'}
          onClick={() => onJump(d.messageId)}
        >
          {d.kind === 'mention' ? '@ ' : '↓ '}{d.label}
        </button>
      ))}
    </>
  )
}

/**
 * Work out which messages sit outside the viewport at the moment the chat opens.
 *
 * `scrollTop === 0` means there is history above (more than one screenful and we start
 * pinned to the bottom), so the "above" chip points at the first unread message. The
 * "below" chip is for an explicit jump-to-older state; with the app's default "newest at
 * bottom" behaviour, only "above" normally appears.
 */
export function computeJumps(
  messages: DMMessage[],
  currentUser: string,
  nameOf: (username: string) => string,
  limit = 20,
): JumpData[] {
  const fromOthers = messages.filter((message) => message.from !== currentUser)
  if (fromOthers.length <= limit) return []
  const backlog = fromOthers.slice(0, -limit)
  if (backlog.length === 0) return []
  const mentioned = backlog.filter((message) => message.mentions?.includes(currentUser))
  const chosen = mentioned.length > 0 ? mentioned[mentioned.length - 1] : backlog[backlog.length - 1]
  return [
    {
      where: 'above',
      kind: mentioned.length > 0 ? 'mention' : 'unread',
      label: mentioned.length > 0 ? `${nameOf(chosen.from)} @了你` : `${backlog.length} 条未读`,
      messageId: chosen.id,
    },
  ]
}

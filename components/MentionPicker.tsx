'use client'

import { useEffect, useRef } from 'react'

export type MentionState = { at: number; query: string }

/**
 * Find the "@…" the caret is sitting inside, or null.
 *
 * Same rule as HC's reply box: search back for the last @ (full-width ＠ counts too) and
 * require everything between it and the caret to be name characters. A space or
 * punctuation means the mention is finished, so the panel closes rather than hanging
 * around over unrelated text.
 */
export function mentionStateAt(value: string, caret: number): MentionState | null {
  const head = value.slice(0, caret)
  const start = Math.max(head.lastIndexOf('@'), head.lastIndexOf('＠'))
  if (start < 0) return null
  const query = head.slice(start + 1)
  if (!/^[\w一-龥]{0,30}$/.test(query)) return null
  return { at: start, query }
}

/**
 * Candidates for a query: substring match (so "wh" finds "zwh"), with prefix matches
 * sorted first so typing "z" puts zwh1/zwh2 at the top instead of burying them.
 */
export function mentionCandidates(names: string[], query: string, limit = 8): string[] {
  const q = query.toLowerCase()
  return names
    .filter((name) => name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.toLowerCase().startsWith(q)) - Number(a.toLowerCase().startsWith(q)))
    .slice(0, limit)
}

/**
 * The @ panel itself: a list above the composer.
 *
 * Keyboard first — arrows move, Enter picks, Escape closes — because a chat box that
 * requires a mouse tap to mention someone is slower than typing the name out.
 */
export function MentionPicker({
  names,
  active,
  onPick,
  onHover,
}: {
  names: string[]
  active: number
  onPick: (name: string) => void
  onHover: (index: number) => void
}) {
  const listRef = useRef<HTMLDivElement | null>(null)

  // Keep the highlighted row in view when the selection is moved by the keyboard.
  useEffect(() => {
    const el = listRef.current?.children[active] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (names.length === 0) return null

  return (
    <div className="hc-mention-panel" role="listbox" aria-label="选择要提醒的人" ref={listRef}>
      {names.map((name, index) => (
        <button
          key={name}
          type="button"
          role="option"
          aria-selected={index === active}
          className={index === active ? 'hc-mention-item hc-mention-item-on' : 'hc-mention-item'}
          // mousedown, not click: the input must not blur before we read the caret.
          onMouseDown={(event) => {
            event.preventDefault()
            onPick(name)
          }}
          onMouseEnter={() => onHover(index)}
        >
          <span className="hc-mention-at">@</span>
          {name}
        </button>
      ))}
    </div>
  )
}

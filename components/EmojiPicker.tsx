'use client'

import { useState } from 'react'

/** Same category layout as HC's picker: a grid plus a bottom tab row. */
const CATEGORIES: Array<{ icon: string; label: string; emojis: string[] }> = [
  {
    icon: '😀',
    label: '笑脸',
    emojis: ['😀', '😄', '😅', '🤣', '😂', '🙂', '😉', '😊', '😍', '😘', '😜', '🤪', '🤔', '🤨', '😴', '😭', '🥺', '😱', '😡', '🥳', '😎', '🤓'],
  },
  {
    icon: '👋',
    label: '手势',
    emojis: ['👍', '👎', '👏', '🙏', '💪', '🤝', '👋', '✌️', '🤞', '👌', '🤙', '🫡'],
  },
  {
    icon: '❤️',
    label: '爱心',
    emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '💖', '💘', '💔', '💯'],
  },
  {
    icon: '🐶',
    label: '动物',
    emojis: ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐷', '🐮', '🐔', '🐧', '🦄', '🐢', '🐟'],
  },
  {
    icon: '🍔',
    label: '食物',
    emojis: ['🍎', '🍌', '🍇', '🍉', '🍓', '🥝', '🍅', '🥕', '🍚', '🍜', '🍔', '🍟', '🍰', '🎂', '🧋'],
  },
  {
    icon: '⚽',
    label: '活动',
    emojis: ['⚽', '🏀', '🏓', '🏸', '🎮', '🎲', '🎧', '🎤', '🎬', '🎨', '🎯', '🎁', '🎉', '🏆'],
  },
  {
    icon: '📱',
    label: '物品',
    emojis: ['📱', '💻', '⌚', '📷', '🔑', '💡', '📚', '✏️', '🚗', '✈️', '🚀', '⏰', '💰', '🔒'],
  },
  {
    icon: '✅',
    label: '符号',
    emojis: ['✅', '❌', '⭐', '🌟', '⚡', '🔥', '💧', '🌈', '☀️', '🌙', '❄️', '🎵', '➕', '➖', '⚠️', '❗', '❓'],
  },
]

/**
 * Floating emoji popover, modelled on HC's picker: a compact rounded card anchored
 * above the tools button, grid + category tabs, no header. The container (ChatTools)
 * supplies the absolute positioning and the click-away backdrop.
 */
export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [tab, setTab] = useState(0)
  const current = CATEGORIES[tab] ?? CATEGORIES[0]

  return (
    <div className="hc-emoji" role="dialog" aria-label="选择表情">
      <div className="hc-emoji-grid">
        {current.emojis.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="hc-emoji-cell"
            aria-label={`插入 ${emoji}`}
            onClick={() => onPick(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
      <div className="hc-emoji-tabs">
        {CATEGORIES.map((category, index) => (
          <button
            key={category.label}
            type="button"
            className={index === tab ? 'hc-emoji-tab hc-emoji-tab-on' : 'hc-emoji-tab'}
            aria-label={category.label}
            aria-pressed={index === tab}
            title={category.label}
            onClick={() => setTab(index)}
          >
            {category.icon}
          </button>
        ))}
      </div>
    </div>
  )
}

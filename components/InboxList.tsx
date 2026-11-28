'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Conversation } from '@/lib/inbox'

/** "3 分钟前" style, matching how the rest of the app talks about time. */
function relTime(ts: number): string {
  if (!ts) return ''
  const diff = Date.now() - ts
  const minute = 60_000
  const hour = 3_600_000
  const day = 86_400_000
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前`
  return new Date(ts).toLocaleDateString()
}

/**
 * The unified message list: DMs and community group chats together, pinned first.
 *
 * Long-press (and right-click) opens the per-row menu for pin/mute. Those are personal
 * settings, so they are toggled here rather than hidden in a settings page the user
 * would have to go find.
 */
export function InboxList({ conversations }: { conversations: Conversation[] }) {
  const router = useRouter()
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function toggle(id: string, field: 'pinned' | 'muted') {
    if (busy) return
    setBusy(true)
    try {
      await fetch('/api/chat-prefs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, field }),
      })
      router.refresh()
    } finally {
      setBusy(false)
      setMenuFor(null)
    }
  }

  if (conversations.length === 0) {
    return <p className="hc-empty-line">还没有会话。加入一个社区，就能和里面的成员聊起来了。</p>
  }

  return (
    <div className="hc-list">
      {conversations.map((conversation) => {
        const href =
          conversation.kind === 'dm'
            ? `/messages/${conversation.threadId}`
            : `/c/${conversation.slug}/chat`
        const badge = conversation.muted ? 0 : conversation.unread
        const preview = conversation.lastBody || (conversation.kind === 'group' ? '社区大群' : '还没有消息')
        const author =
          conversation.lastFrom && conversation.lastFrom !== ''
            ? conversation.kind === 'dm'
              ? ''
              : `${conversation.lastFrom}：`
            : ''
        return (
          <div key={conversation.id} className="hc-inbox-row-wrap">
            <Link
              className="hc-list-row hc-inbox-row"
              href={href}
              onContextMenu={(event) => {
                event.preventDefault()
                setMenuFor(conversation.id)
              }}
            >
              <span className="hc-avatar hc-avatar-soft" aria-hidden="true">
                {conversation.title.slice(0, 1).toUpperCase()}
              </span>
              <span className="hc-list-main hc-inbox-main">
                <span className="hc-inbox-top">
                  <span className="hc-inbox-title">
                    {conversation.pinned ? <span className="hc-inbox-pin">📌</span> : null}
                    {conversation.kind === 'group' ? `# ${conversation.title}` : conversation.title}
                  </span>
                  <span className="hc-inbox-time">{relTime(conversation.lastAt)}</span>
                </span>
                <span className="hc-inbox-preview">
                  {conversation.muted ? <span className="hc-inbox-muted">静音</span> : null}
                  {author}
                  {preview}
                </span>
              </span>
              {badge > 0 ? (
                <span className="hc-badge-dot" aria-label={`${badge} 条未读`}>
                  {badge > 99 ? '99+' : badge}
                </span>
              ) : null}
              <button
                type="button"
                className="hc-inbox-more"
                aria-label="会话设置"
                onClick={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  setMenuFor(menuFor === conversation.id ? null : conversation.id)
                }}
              >
                ⋯
              </button>
            </Link>
            {menuFor === conversation.id ? (
              <div className="hc-inbox-menu">
                <button type="button" onClick={() => toggle(conversation.id, 'pinned')}>
                  {conversation.pinned ? '取消置顶' : '置顶'}
                </button>
                <button type="button" onClick={() => toggle(conversation.id, 'muted')}>
                  {conversation.muted ? '取消免打扰' : '免打扰'}
                </button>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

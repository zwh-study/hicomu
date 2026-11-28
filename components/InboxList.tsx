'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Conversation } from '@/lib/inbox'
import { MessageMenu, useLongPress } from './MessageActions'
import { useInboxStream } from './useInboxStream'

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
 * State arrives over SSE (see useInboxStream) — badges, previews and timestamps update
 * live, and a conversation read elsewhere clears its badge here without a reload.
 *
 * Long-press (and right-click) opens the per-row menu for pin/mute. Those are personal
 * settings, so they are toggled here rather than hidden in a settings page the user
 * would have to go find.
 */
export function InboxList({
  initial,
  initialUnread,
}: {
  initial: Conversation[]
  initialUnread: number
}) {
  const router = useRouter()
  const { conversations } = useInboxStream(initial, initialUnread)
  const [menu, setMenu] = useState<{ conversation: Conversation; point: { x: number; y: number } } | null>(null)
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
      setMenu(null)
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
              : `${conversation.lastFromName ?? conversation.lastFrom}：`
            : ''
        return (
          <div key={conversation.id} className="hc-inbox-row-wrap">
            <InboxRow
              href={href}
              title={conversation.kind === 'group' ? `# ${conversation.title}` : conversation.title}
              initial={conversation.title.slice(0, 1).toUpperCase()}
              pinned={conversation.pinned}
              muted={conversation.muted}
              badge={badge}
              author={author}
              preview={preview}
              time={relTime(conversation.lastAt)}
              onOpenMenu={(point) => setMenu({ conversation, point })}
            />
          </div>
        )
      })}
      {menu ? (
        <MessageMenu
          point={menu.point}
          onClose={() => setMenu(null)}
          actions={[
            {
              label: menu.conversation.pinned ? '取消置顶' : '置顶',
              onSelect: () => toggle(menu.conversation.id, 'pinned'),
            },
            {
              label: menu.conversation.muted ? '取消免打扰' : '免打扰',
              onSelect: () => toggle(menu.conversation.id, 'muted'),
            },
          ]}
        />
      ) : null}
    </div>
  )
}

/**
 * One inbox row. Split out so the long-press handlers are not rebuilt on every render of
 * the list, and so the menu opens at the pointer rather than at a fixed offset — the
 * previous version always placed it 44px below the row's top-right corner, which could
 * put it nowhere near what the user pressed.
 */
function InboxRow({
  href,
  title,
  initial,
  pinned,
  muted,
  badge,
  author,
  preview,
  time,
  onOpenMenu,
}: {
  href: string
  title: string
  initial: string
  pinned: boolean
  muted: boolean
  badge: number
  author: string
  preview: string
  time: string
  onOpenMenu: (point: { x: number; y: number }) => void
}) {
  const longPress = useLongPress(onOpenMenu)
  return (
    <Link
      className="hc-list-row hc-inbox-row"
      href={href}
      {...longPress}
    >
      <span className="hc-avatar hc-avatar-soft" aria-hidden="true">
        {initial}
      </span>
      <span className="hc-list-main hc-inbox-main">
        <span className="hc-inbox-top">
          <span className="hc-inbox-title">
            {pinned ? <span className="hc-inbox-pin">📌</span> : null}
            {title}
          </span>
          <span className="hc-inbox-time">{time}</span>
        </span>
        <span className="hc-inbox-preview">
          {muted ? <span className="hc-inbox-muted">静音</span> : null}
          {author}
          {preview}
        </span>
      </span>
      {badge > 0 ? (
        <span className="hc-badge-dot" aria-label={`${badge} 条未读`}>
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </Link>
  )
}

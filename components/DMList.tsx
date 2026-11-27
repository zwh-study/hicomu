import Link from 'next/link'
import type { DMThread } from '@/lib/types'

/**
 * The personal-layer message list. Only DM threads appear here — the community group
 * chat is a separate surface (`/c/<slug>/chat`) and is deliberately absent.
 */
export function DMList({ threads, currentUser }: { threads: DMThread[]; currentUser: string }) {
  return (
    <div className="hc-list">
      {threads.map((thread) => {
        const peer = thread.a === currentUser ? thread.b : thread.a
        return (
          <Link key={thread.id} className="hc-list-row" href={`/messages/${thread.id}`}>
            <span className="hc-avatar hc-avatar-soft" aria-hidden="true">
              {peer.slice(0, 1).toUpperCase()}
            </span>
            <span className="hc-list-main">{peer}</span>
            <span className="hc-list-arrow" aria-hidden="true">
              →
            </span>
          </Link>
        )
      })}
      {threads.length === 0 ? <p className="hc-empty-line">还没有私聊。</p> : null}
    </div>
  )
}

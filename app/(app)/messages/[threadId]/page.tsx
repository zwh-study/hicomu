import type { Viewport } from 'next'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { findUser } from '@/lib/users'
import { listDMMessagesPage, listThreads } from '@/lib/dm'
import { DMChat } from '@/components/DMChat'
import { BackLink } from '@/components/BackLink'

// Same keyboard rule as the group chat: the layout viewport must shrink, not the visual
// one, or the `100dvh` box's composer hides under the soft keyboard.
export const viewport: Viewport = { interactiveWidget: 'resizes-content' }

/**
 * One conversation. The thread must appear in the viewer's own list — that check is the
 * same participant check `listDMMessages` enforces, but done first so outsiders get a
 * 404 rather than a 500 from the thrown `forbidden`.
 */
export default async function DMThreadPage({ params }: { params: Promise<{ threadId: string }> }) {
  const user = await requireUser()
  const { threadId } = await params
  const threads = await listThreads(user.username)
  const thread = threads.find((item) => item.id === threadId)
  if (!thread) notFound()

  // First screenful only; earlier pages load when the reader reaches the top.
  const page = await listDMMessagesPage({ threadId, viewer: user.username })
  const peer = thread.a === user.username ? thread.b : thread.a
  const peerUser = await findUser(peer)
  // A username is an identifier (like a WeChat ID), never a display label.
  const peerName = peerUser?.displayName ?? peer

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/messages" />
      </div>
      <h1 className="hc-page-title">{peerName}</h1>
      <DMChat
        threadId={threadId}
        initial={page.messages}
        initialHasMore={page.hasMore}
        initialReadAt={thread.readAt?.[user.username] ?? 0}
        currentUser={user.username}
        selfName={user.displayName}
        peerName={peerName}
        peerUsername={peer}
      />
    </section>
  )
}

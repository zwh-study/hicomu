import type { Viewport } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { listDMMessages, listThreads } from '@/lib/dm'
import { DMChat } from '@/components/DMChat'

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

  const messages = await listDMMessages(threadId, user.username)
  const peer = thread.a === user.username ? thread.b : thread.a

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href="/messages">
          ← 消息
        </Link>
      </div>
      <h1 className="hc-page-title">{peer}</h1>
      <DMChat threadId={threadId} initial={messages} currentUser={user.username} />
    </section>
  )
}

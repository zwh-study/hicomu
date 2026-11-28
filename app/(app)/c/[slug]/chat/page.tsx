import type { Viewport } from 'next'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership, loadMembers } from '@/lib/communities'
import { listChatMessages } from '@/lib/chat'
import { ChatRoom } from '@/components/ChatRoom'
import { BackLink } from '@/components/BackLink'

// `resizes-content` shrinks the layout viewport when the phone soft keyboard opens, so a
// `100dvh` chat box keeps its composer visible instead of being covered. Without it the
// default (`resizes-visual`) leaves the composer under the keyboard.
export const viewport: Viewport = { interactiveWidget: 'resizes-content' }

/**
 * Community group chat. Members only — an outsider gets the same 404 as a bad slug.
 *
 * Reached two ways: from the community page and from the unified 消息 list. The back
 * control reflects that instead of always returning to the community.
 */
export default async function ChatPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership) notFound()

  const [messages, members] = await Promise.all([
    listChatMessages({ communityId: community.id, username: user.username }),
    loadMembers(community.id),
  ])

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={`/c/${community.slug}`} label={community.name} />
      </div>
      <h1 className="hc-page-title">群聊</h1>
      <ChatRoom
        communityId={community.id}
        initial={messages}
        currentUser={user.username}
        members={members.map((member) => member.username)}
      />
    </section>
  )
}

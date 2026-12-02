import type { Viewport } from 'next'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership, loadMembers } from '@/lib/communities'
import { loadUsers } from '@/lib/users'
import { chatReadAt, listChatMessagesPage } from '@/lib/chat'
import { ChatRoom } from '@/components/ChatRoom'
import { BackLink } from '@/components/BackLink'

// `resizes-content` shrinks the layout viewport when the phone soft keyboard opens, so a
// `100dvh` chat box keeps its composer visible instead of being covered. Without it the
// default (`resizes-visual`) leaves the composer under the keyboard.
export const viewport: Viewport = { interactiveWidget: 'resizes-content' }

/**
 * Space group chat. Members only — an outsider gets the same 404 as a bad slug.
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

  const [page, members, readAt] = await Promise.all([
    // First screenful only: older pages are loaded on demand when the reader reaches
    // the top. `hasMore` is what drives that trigger on the client.
    listChatMessagesPage({ spaceId: community.id, username: user.username }),
    loadMembers(community.id),
    chatReadAt({ spaceId: community.id, username: user.username }),
  ])
  // Display names and avatars for the @ picker and message attribution.
  const users = new Map((await loadUsers()).map((user) => [user.username, user] as const))
  const nameOf = new Map<string, string>()
  for (const member of members) {
    nameOf.set(member.username, users.get(member.username)?.displayName ?? member.username)
  }

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={`/c/${community.slug}`} />
      </div>
      {/* The group chat has no name of its own — it IS the community's built-in room,
          so the community name is the honest title. The `#` matches the inbox row. */}
      <h1 className="hc-page-title"># {community.name}</h1>
      <ChatRoom
        key={community.id}
        spaceId={community.id}
        initial={page.messages}
        initialHasMore={page.hasMore}
        initialReadAt={readAt}
        currentUser={user.username}
        members={members.map((member) => {
          const profile = users.get(member.username)
          return {
            username: member.username,
            name: nameOf.get(member.username) ?? member.username,
            avatarColor: profile?.avatarColor ?? '#64748b',
            avatarImage: profile?.avatarImage ?? null,
          }
        })}
      />
    </section>
  )
}

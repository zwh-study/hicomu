import Link from 'next/link'
import { optionalUser } from '@/lib/session'
import { listContacts } from '@/lib/contacts'
import { listInbox } from '@/lib/inbox'
import { InboxList } from '@/components/InboxList'
import { NewDMButton } from '@/components/NewDMButton'

/**
 * 消息 — the unified inbox: community group chats and DMs in one list.
 *
 * The create-a-chat affordance used to be a full form sitting in the middle of this
 * page; it is now a "+" in the header that opens a sheet. The form itself did not
 * change, only how much room it takes when idle.
 */
export default async function MessagesPage() {
  const user = await optionalUser()
  if (!user) {
    return (
      <section>
        <div className="hc-page-head">
          <h1 className="hc-page-title">消息</h1>
        </div>
        <p className="hc-empty-line">登录后查看私聊和社区群聊。</p>
        <p className="hc-hint">
          <Link className="hc-link" href="/login">
            登录
          </Link>
          或
          <Link className="hc-link" href="/register">
            注册
          </Link>
          后开始聊天。
        </p>
      </section>
    )
  }
  const [conversations, contacts] = await Promise.all([listInbox(user.username), listContacts(user.username)])
  const candidates = [...contacts.friends, ...contacts.communityMembers].map((contact) => ({
    username: contact.username,
    displayName: contact.displayName,
    avatarColor: contact.avatarColor,
    avatarImage: contact.avatarImage,
  }))

  const unread = conversations.reduce((sum, c) => (c.muted ? sum : sum + c.unread), 0)

  return (
    <section>
      <div className="hc-page-head">
        <h1 className="hc-page-title">消息</h1>
        {candidates.length > 0 ? <NewDMButton contacts={candidates} /> : null}
      </div>
      <InboxList initial={conversations} initialUnread={unread} />
      {candidates.length === 0 ? (
        <p className="hc-hint">加入一个社区后，就能和社区里的成员私聊了。</p>
      ) : null}
    </section>
  )
}

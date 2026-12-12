import { requireUser } from '@/lib/session'
import { listContacts } from '@/lib/contacts'
import { BackLink } from '@/components/BackLink'
import { AddFriendButton } from '@/components/AddFriendButton'
import { MessageFriendButton } from '@/components/MessageFriendButton'
import { Avatar } from '@/components/Avatar'

/**
 * 私友 lives in the DM relation table, not in any membership table. That is what makes
 * "退出社区后仍然是私友" true, and why this page can list a friend who shares no
 * current community with the viewer.
 */
export default async function FriendsPage() {
  const user = await requireUser()
  const contacts = await listContacts(user.username)

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me" label="我的" />
      </div>
      <h1 className="hc-page-title">私友</h1>
      <p className="hc-hint">退出社区后，私友和聊天记录仍会保留。</p>

      <h2 className="hc-section-title">我的私友（{contacts.friends.length}）</h2>
      {contacts.friends.length === 0 ? (
        <p className="hc-empty-line">还没有私友。从下面同社区的人里加一个。</p>
      ) : (
        <div className="hc-list">
          {contacts.friends.map((friend) => (
            <div key={friend.username} className="hc-list-row">
              <Avatar
                name={friend.displayName}
                color={friend.avatarColor}
                image={friend.avatarImage}
                href={`/h/${friend.username}`}
              />
              <span className="hc-list-main">
                {friend.displayName}
                <span className="hc-friend-id">HC号：{friend.username}</span>
              </span>
              <MessageFriendButton username={friend.username} />
            </div>
          ))}
        </div>
      )}

      <h2 className="hc-section-title">同社区的人（{contacts.communityMembers.length}）</h2>
      {contacts.communityMembers.length === 0 ? (
        <p className="hc-empty-line">暂时没有更多同社区的人。</p>
      ) : (
        <div className="hc-list">
          {contacts.communityMembers.map((member) => (
            <div key={member.username} className="hc-list-row">
              <Avatar
                name={member.displayName}
                color={member.avatarColor}
                image={member.avatarImage}
                href={`/h/${member.username}`}
              />
              <span className="hc-list-main">
                {member.displayName}
                <span className="hc-friend-id">HC号：{member.username}</span>
              </span>
              <AddFriendButton username={member.username} />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

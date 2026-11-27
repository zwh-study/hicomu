import { requireUser } from '@/lib/session'
import { listThreads } from '@/lib/dm'
import { listContacts } from '@/lib/contacts'
import { DMList } from '@/components/DMList'
import { NewDMForm } from '@/components/NewDMForm'

/**
 * Personal-layer messages: DM threads only. `contacts` is the union of friends and
 * people who currently share a community, with friends winning when both apply.
 */
export default async function MessagesPage() {
  const user = await requireUser()
  const threads = await listThreads(user.username)
  const contacts = await listContacts(user.username)
  const candidates = [...contacts.friends, ...contacts.communityMembers].map((contact) => ({
    username: contact.username,
    displayName: contact.displayName,
  }))

  return (
    <section>
      <h1 className="hc-page-title">消息</h1>
      <DMList threads={threads} currentUser={user.username} />
      {candidates.length > 0 ? (
        <NewDMForm contacts={candidates} />
      ) : (
        <p className="hc-hint">加入一个社区后，就能和社区里的成员私聊了。</p>
      )}
    </section>
  )
}

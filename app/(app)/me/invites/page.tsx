import { requireUser } from '@/lib/session'
import { listSiteInvitesForUser, userMonthlyInviteState } from '@/lib/site-invites'
import { BackLink } from '@/components/BackLink'
import { MyInvites } from '@/components/MyInvites'

/** Every account's own monthly registration invites; codes never cross accounts here. */
export default async function MyInvitesPage() {
  const user = await requireUser()
  const now = Date.now()
  const [invites, state] = await Promise.all([
    listSiteInvitesForUser(user.username),
    userMonthlyInviteState(user.username, now),
  ])

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me" label="我的" />
      </div>
      <h1 className="hc-page-title">我的邀请码</h1>
      <MyInvites initialInvites={invites} initialState={state} now={now} />
    </section>
  )
}

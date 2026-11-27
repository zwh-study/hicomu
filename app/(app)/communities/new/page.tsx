import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { CreateCommunityForm } from '@/components/CreateCommunityForm'

/**
 * Only creating a new community lives here. Joining an existing one happens through that
 * community's `/c/<slug>` page (the invite-code card) — the switcher's
 * "创建或加入社区" lands here because a join link carries its own code.
 */
export default async function NewCommunityPage() {
  await requireUser()
  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href="/me">
          ← 我的
        </Link>
      </div>
      <h1 className="hc-page-title">创建社区</h1>
      <CreateCommunityForm />
    </section>
  )
}

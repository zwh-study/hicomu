import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { ProfileEditor } from '@/components/ProfileEditor'

/** The profile editor has its own URL so it is not dumped inline on 我的. */
export default async function ProfilePage() {
  const user = await requireUser()
  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href="/me">
          ← 我的
        </Link>
      </div>
      <h1 className="hc-page-title">编辑资料</h1>
      <ProfileEditor
        initial={{
          username: user.username,
          displayName: user.displayName,
          avatarColor: user.avatarColor,
          avatarImage: user.avatarImage ?? null,
        }}
      />
    </section>
  )
}

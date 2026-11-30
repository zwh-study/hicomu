import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getAnnouncement } from '@/lib/announcement'
import { AnnouncementEditor } from '@/components/AnnouncementEditor'

/** Site announcement management, site-admin only. */
export default async function AnnouncementSettingsPage() {
  const user = await requireUser()
  if (user.siteRole !== 'admin') notFound()
  const announcement = await getAnnouncement()

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href="/me/settings">
          ← 设置
        </Link>
      </div>
      <h1 className="hc-page-title">站点公告</h1>
      <AnnouncementEditor initial={announcement} />
    </section>
  )
}

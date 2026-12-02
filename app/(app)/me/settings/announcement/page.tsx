import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { isSiteAdmin } from '@/lib/users'
import { getAnnouncement } from '@/lib/announcement'
import { BackLink } from '@/components/BackLink'
import { AnnouncementEditor } from '@/components/AnnouncementEditor'

/** Site announcement management, site-admin only. */
export default async function AnnouncementSettingsPage() {
  const user = await requireUser()
  if (!isSiteAdmin(user)) notFound()
  const announcement = await getAnnouncement()

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me/settings" label="设置" />
      </div>
      <h1 className="hc-page-title">站点公告</h1>
      <AnnouncementEditor initial={announcement} />
    </section>
  )
}

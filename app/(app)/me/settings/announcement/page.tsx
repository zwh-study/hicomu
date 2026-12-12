import { notFound, redirect } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { isSiteAdmin } from '@/lib/users'

/** Redirect legacy announcement settings URL into the unified Site Management page. */
export default async function AnnouncementSettingsPage() {
  const user = await requireUser()
  if (!isSiteAdmin(user)) notFound()
  redirect('/me/settings/site#site-announcement')
}

import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { isSiteAdmin, listSiteAdmins } from '@/lib/users'
import { listSiteInvites } from '@/lib/site-invites'
import { BackLink } from '@/components/BackLink'
import { SiteAdminPanel } from '@/components/SiteAdminPanel'

/** Site management: invite codes for every site admin, admin editing for the owner. */
export default async function SiteSettingsPage() {
  const user = await requireUser()
  if (!isSiteAdmin(user)) notFound()

  const [invites, admins] = await Promise.all([listSiteInvites(), listSiteAdmins()])
  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me/settings" label="设置" />
      </div>
      <h1 className="hc-page-title">站点管理</h1>
      <SiteAdminPanel
        viewer={{
          username: user.username,
          displayName: user.displayName,
          siteRole: user.siteRole,
        }}
        initialInvites={invites}
        initialAdmins={admins.map((admin) => ({
          username: admin.username,
          displayName: admin.displayName,
          siteRole: admin.siteRole,
        }))}
        now={Date.now()}
      />
    </section>
  )
}

import Link from 'next/link'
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
      <section className="hc-card">
        <h2 className="hc-section-title">探索页</h2>
        <p className="hc-hint">编排全站公开内容页的模块、名称、简介与主题色。</p>
        <Link className="hc-button" href="/explore/settings/layout">
          打开探索页设置 →
        </Link>
      </section>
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

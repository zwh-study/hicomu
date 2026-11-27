import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership, loadMembers } from '@/lib/communities'
import { listInvites } from '@/lib/joins'
import { getInstalledPluginStates, type InstalledPluginState } from '@/lib/plugins/host'
import { listReports } from '@/lib/reports'
import { loadUsers } from '@/lib/users'
import { CommunitySettings } from '@/components/CommunitySettings'

/**
 * Community 管理后台. Owner/admin only — everyone else gets the same 404 as a bad slug, so
 * the page's existence (and the invite codes it loads) never leaks to a member.
 *
 * Invite codes are read here unconditionally because the gate above has already run. The
 * client component receives them only from this already-gated render.
 */
export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) notFound()

  // One users read, joined in memory — `findUser` per member would re-read users.json N times.
  const users = new Map((await loadUsers()).map((entry) => [entry.username, entry]))
  const members = (await loadMembers(community.id)).map((member) => ({
    ...member,
    displayName: users.get(member.username)?.displayName ?? member.username,
  }))

  // A plugin that was installed and later removed from the registry throws here; a
  // settings page must still render, so drop the orphans instead of 500ing.
  let plugins: InstalledPluginState[] = []
  try {
    plugins = await getInstalledPluginStates(community.id)
  } catch {
    plugins = []
  }

  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href={`/c/${community.slug}`}>
          ← {community.name}
        </Link>
      </div>
      <h1 className="hc-page-title">设置</h1>
      <CommunitySettings
        community={community}
        role={membership.role}
        inviteCodes={await listInvites(community.id)}
        members={members}
        plugins={plugins}
        reports={await listReports(community.id)}
      />
    </section>
  )
}

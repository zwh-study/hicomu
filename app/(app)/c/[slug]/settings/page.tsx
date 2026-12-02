import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership, loadMembers } from '@/lib/communities'
import { listInvites, listJoinRequests } from '@/lib/joins'
import { joinPluginId, loadCommunityManifest } from '@/lib/plugins/host'
import { listReports } from '@/lib/reports'
import { isSiteAdmin, loadUsers } from '@/lib/users'
import { CommunitySettings } from '@/components/CommunitySettings'
import { BackLink } from '@/components/BackLink'

/**
 * Space 管理后台. Owner/admin only — everyone else gets the same 404 as a bad slug, so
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

  const manifest = await loadCommunityManifest(community.id)

  // The active join plugin drives which join section the settings page shows. A manifest
  // with no usable join install renders the queue but no active mode; switching fixes it.
  let activeJoinPlugin = ''
  try {
    activeJoinPlugin = joinPluginId(manifest)
  } catch {
    activeJoinPlugin = ''
  }
  const joinRequests = (await listJoinRequests(community.id)).map((request) => ({
    ...request,
    displayName: users.get(request.username)?.displayName ?? request.username,
  }))

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={`/c/${community.slug}`} label={community.name} />
      </div>
      <h1 className="hc-page-title">设置</h1>
      <CommunitySettings
        community={community}
        role={membership.role}
        inviteCodes={await listInvites(community.id)}
        joinPluginId={activeJoinPlugin}
        joinRequests={joinRequests}
        members={members}
        reports={await listReports(community.id)}
        siteAdmin={isSiteAdmin(user)}
      />
    </section>
  )
}

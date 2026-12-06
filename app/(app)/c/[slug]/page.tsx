import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership, loadMembers } from '@/lib/communities'
import { loadCommunityManifest } from '@/lib/plugins/host'
import { approvedCommunityPluginMap } from '@/lib/community-plugins'
import { communityAccess, joinAccessFor } from '@/lib/visibility'
import { joinPluginForSpace } from '@/lib/joins'
import { getPrefs } from '@/lib/prefs'
import { loadPortalStreams, resolvePortalModules } from '@/lib/portal'
import { CommunityHome } from '@/components/CommunityHome'
import { JoinCard, type JoinMode } from '@/components/JoinCard'

/** The server knows which join plugin is active; the card only needs its UI shape. */
function toJoinMode(pluginId: string | null): JoinMode {
  return pluginId === 'invite-code' || pluginId === 'join-request' || pluginId === 'open-join'
    ? pluginId
    : 'none'
}

/**
 * Space home (portal). Access rules from the design spec §3.6:
 *   - private + non-member  → 404 (the community's existence stays hidden)
 *   - unlisted + non-member → minimal intro + join card (`?invite=` prefills the code)
 *   - public  + non-member  → minimal intro + join card (full public browse is M5)
 */
export default async function CommunityPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ invite?: string | string[] }>
}) {
  const user = await requireUser()
  const { slug } = await params
  const community = await getCommunityBySlug(slug)
  if (!community || community.hiddenAt) notFound()

  const membership = await getMembership(community.id, user.username)
  const access = communityAccess(user, community, membership)
  const joinMode = membership ? 'none' : toJoinMode(await joinPluginForSpace(community.id))

  if (access === 'none') {
    // Private + non-member: only an invite link (`?invite=` with a code) is the
    // capability that reveals the community here — a bare slug still 404s.
    const { invite: privateInvite } = await searchParams
    if (joinAccessFor(community, privateInvite) !== 'join') notFound()
    const code = Array.isArray(privateInvite) ? privateInvite[0] : privateInvite
    return (
      <JoinCard
        spaceId={community.id}
        communityName={community.name}
        intro={community.intro}
        mode={joinMode}
        initialCode={typeof code === 'string' ? code.slice(0, 128) : ''}
        hint="这个社区未公开，需要邀请码才能加入。"
      />
    )
  }

  if (access !== 'member' || !membership) {
    const { invite: rawInvite } = await searchParams
    const invite = Array.isArray(rawInvite) ? rawInvite[0] : rawInvite
    return (
      <JoinCard
        spaceId={community.id}
        communityName={community.name}
        intro={community.intro}
        mode={joinMode}
        initialCode={typeof invite === 'string' ? invite.slice(0, 128) : ''}
        hint="这个社区需要邀请码才能加入。"
      />
    )
  }

  const manifest = await loadCommunityManifest(community.id)
  const communityPlugins = await approvedCommunityPluginMap()
  const members = await loadMembers(community.id)
  const prefs = await getPrefs(user.username)
  const hiddenModules = prefs.perSpace[community.id]?.hiddenModules ?? []
  const allModules = resolvePortalModules(manifest, [], 'community', communityPlugins)
  const modules = resolvePortalModules(manifest, hiddenModules, 'community', communityPlugins)
  const blogEnabled = manifest.plugins.some((install) => install.id === 'blog' && install.enabled)
  const streams = await loadPortalStreams({
    community,
    viewer: user,
    membership,
    modules,
  })

  return (
    <CommunityHome
      community={community}
      membership={membership}
      memberCount={members.length}
      modules={modules}
      allModules={allModules}
      streams={streams}
      prefs={prefs}
      blogEnabled={blogEnabled}
    />
  )
}

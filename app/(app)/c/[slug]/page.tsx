import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getCommunityBySlug, getMembership, loadMembers } from '@/lib/communities'
import { loadCommunityManifest } from '@/lib/plugins/host'
import { officialPlugins } from '@/lib/plugins/registry'
import { communityAccess, joinAccessFor } from '@/lib/visibility'
import { getPrefs } from '@/lib/prefs'
import { CommunityHome } from '@/components/CommunityHome'
import { JoinCard } from '@/components/JoinCard'
import type { PluginManifest } from '@/lib/types'

/**
 * Community home (portal). Access rules from the design spec §3.6:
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

  if (access === 'none') {
    // Private + non-member: only an invite link (`?invite=` with a code) is the
    // capability that reveals the community here — a bare slug still 404s.
    const { invite: privateInvite } = await searchParams
    if (joinAccessFor(community, privateInvite) !== 'join') notFound()
    const code = Array.isArray(privateInvite) ? privateInvite[0] : privateInvite
    return (
      <JoinCard
        communityId={community.id}
        communityName={community.name}
        intro={community.intro}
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
        communityId={community.id}
        communityName={community.name}
        intro={community.intro}
        initialCode={typeof invite === 'string' ? invite.slice(0, 128) : ''}
        hint={
          community.visibility === 'public'
            ? '这个社区是公开的，加入后即可参与。'
            : '这个社区未公开，需要邀请码才能加入。'
        }
      />
    )
  }

  const manifest = await loadCommunityManifest(community.id)
  const plugins = manifest.plugins
    .filter((install) => install.enabled)
    .map((install) => officialPlugins[install.id] as PluginManifest | undefined)
    .filter((plugin): plugin is PluginManifest => Boolean(plugin))
  const members = await loadMembers(community.id)
  const prefs = await getPrefs(user.username)
  const hiddenModules = prefs.perCommunity[community.id]?.hiddenModules ?? []

  return (
    <CommunityHome
      community={community}
      membership={membership}
      memberCount={members.length}
      manifest={manifest}
      plugins={plugins}
      hiddenModules={hiddenModules}
      prefs={prefs}
    />
  )
}

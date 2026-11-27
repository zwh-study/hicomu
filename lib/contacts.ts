import { loadCommunities, loadMembers } from './communities'
import { findUser, publicUser } from './users'
import { listFriendUsernames } from './dm'
import type { PublicUser } from './types'

/**
 * Two disjoint lists:
 * - `friends` comes from the DM relation table only, so a friend who left every shared
 *   community stays here (relations outlive membership).
 * - `communityMembers` is people who currently share a community, minus the friends above.
 */
export async function listContacts(username: string): Promise<{
  friends: PublicUser[]
  communityMembers: PublicUser[]
}> {
  const friends: PublicUser[] = []
  for (const name of await listFriendUsernames(username)) {
    const user = await findUser(name)
    if (user) friends.push(publicUser(user))
  }
  const friendNames = new Set(friends.map((friend) => friend.username))
  const communityNames = new Set<string>()
  for (const community of await loadCommunities()) {
    if (community.hiddenAt) continue
    const members = await loadMembers(community.id)
    if (!members.some((member) => member.username === username)) continue
    for (const member of members) {
      if (member.username !== username && !friendNames.has(member.username)) communityNames.add(member.username)
    }
  }
  const communityMembers: PublicUser[] = []
  for (const name of communityNames) {
    const user = await findUser(name)
    if (user) communityMembers.push(publicUser(user))
  }
  return { friends, communityMembers }
}

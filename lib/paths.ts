import path from 'node:path'

export function dataDir(): string {
  return process.env.HICOMU_DATA_DIR ?? path.join(process.cwd(), 'data')
}

export const p = {
  users: () => path.join(dataDir(), 'users.json'),
  siteInvites: () => path.join(dataDir(), 'site-invites.json'),
  loginAttempts: () => path.join(dataDir(), 'login-attempts.jsonl'),
  /** One index for every Space (communities and homes). */
  spaces: () => path.join(dataDir(), 'spaces.json'),
  /** Which community-kind spaces a user belongs to. Homes are not "joined". */
  userCommunities: () => path.join(dataDir(), 'user-communities.json'),
  spaceInvites: () => path.join(dataDir(), 'space-invites.json'),
  joinRequests: () => path.join(dataDir(), 'join-requests.json'),
  dmIndex: () => path.join(dataDir(), 'dm-index.json'),
  dmRelations: () => path.join(dataDir(), 'dm-relations.json'),
  prefs: () => path.join(dataDir(), 'prefs.json'),
  chatPrefs: () => path.join(dataDir(), 'chat-prefs.json'),
  reports: () => path.join(dataDir(), 'reports.json'),
  siteAudit: () => path.join(dataDir(), 'site-audit.jsonl'),
  spaceDir: (spaceId: string) => path.join(dataDir(), 'spaces', spaceId),
  spaceManifest: (spaceId: string) => path.join(dataDir(), 'spaces', spaceId, 'manifest.json'),
  spaceMembers: (spaceId: string) => path.join(dataDir(), 'spaces', spaceId, 'members.json'),
  spaceContent: (spaceId: string, pluginId: string) =>
    path.join(dataDir(), 'spaces', spaceId, 'content', `${pluginId}.jsonl`),
  chatMessages: (spaceId: string) => path.join(dataDir(), 'spaces', spaceId, 'chat.jsonl'),
  spaceMedia: (spaceId: string) => path.join(dataDir(), 'spaces', spaceId, 'media'),
  spaceAudit: (spaceId: string) => path.join(dataDir(), 'spaces', spaceId, 'audit.jsonl'),
  dmThread: (threadId: string) => path.join(dataDir(), 'dm', `${threadId}.jsonl`),
  dmMedia: (threadId: string) => path.join(dataDir(), 'dm-media', threadId),
  /** Global profile avatars (not tied to a Space). */
  avatars: () => path.join(dataDir(), 'avatars'),
}

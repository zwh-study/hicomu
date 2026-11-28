import path from 'node:path'

export function dataDir(): string {
  return process.env.HICOMU_DATA_DIR ?? path.join(process.cwd(), 'data')
}

export const p = {
  users: () => path.join(dataDir(), 'users.json'),
  siteInvites: () => path.join(dataDir(), 'site-invites.json'),
  loginAttempts: () => path.join(dataDir(), 'login-attempts.jsonl'),
  communities: () => path.join(dataDir(), 'communities.json'),
  userCommunities: () => path.join(dataDir(), 'user-communities.json'),
  communityInvites: () => path.join(dataDir(), 'community-invites.json'),
  joinRequests: () => path.join(dataDir(), 'join-requests.json'),
  dmIndex: () => path.join(dataDir(), 'dm-index.json'),
  dmRelations: () => path.join(dataDir(), 'dm-relations.json'),
  prefs: () => path.join(dataDir(), 'prefs.json'),
  chatPrefs: () => path.join(dataDir(), 'chat-prefs.json'),
  reports: () => path.join(dataDir(), 'reports.json'),
  siteAudit: () => path.join(dataDir(), 'site-audit.jsonl'),
  communityDir: (communityId: string) => path.join(dataDir(), 'communities', communityId),
  communityManifest: (communityId: string) => path.join(dataDir(), 'communities', communityId, 'manifest.json'),
  communityMembers: (communityId: string) => path.join(dataDir(), 'communities', communityId, 'members.json'),
  communityContent: (communityId: string, pluginId: string) =>
    path.join(dataDir(), 'communities', communityId, 'content', `${pluginId}.jsonl`),
  chatMessages: (communityId: string) => path.join(dataDir(), 'communities', communityId, 'chat.jsonl'),
  communityMedia: (communityId: string) => path.join(dataDir(), 'communities', communityId, 'media'),
  communityAudit: (communityId: string) => path.join(dataDir(), 'communities', communityId, 'audit.jsonl'),
  dmThread: (threadId: string) => path.join(dataDir(), 'dm', `${threadId}.jsonl`),
}

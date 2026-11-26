export type SiteRole = 'admin' | 'user'
export type CommunityRole = 'owner' | 'admin' | 'builder' | 'member'
export type CommunityVisibility = 'private' | 'unlisted' | 'public'
export type ContentVisibility = 'members' | 'public'
export type PrefTheme = 'system' | 'light' | 'dark'
export type PrefDensity = 'comfortable' | 'compact'

export interface Theme {
  primary: string
  bg: string
  surface: string
  text: string
  radius: number
}

export interface User {
  username: string
  displayName: string
  avatarColor: string
  passwordHash: string
  passwordSalt: string
  siteRole: SiteRole
  createdAt: number
  lastSeenAt: number
}

export interface PublicUser {
  username: string
  displayName: string
  avatarColor: string
  siteRole: SiteRole
}

export interface Community {
  id: string
  slug: string
  name: string
  intro: string
  cover: string | null
  ownerUsername: string
  visibility: CommunityVisibility
  templateId: string
  theme: Theme
  createdAt: number
  hiddenAt: number | null
}

export interface Membership {
  communityId: string
  username: string
  role: CommunityRole
  joinedAt: number
}

export interface PluginInstall {
  id: string
  version: string
  enabled: boolean
  config: Record<string, unknown>
}

export interface CommunityManifest {
  plugins: PluginInstall[]
  layout: string[]
  visibility: CommunityVisibility
  theme: Theme
}

export type Permission = 'members.read' | 'content.read' | 'content.write' | 'media.write' | 'members.admit'

export type PluginSurface =
  | { type: 'nav'; label: string; route: string }
  | { type: 'home-module'; slot: 'main'; size: 'sm' | 'md' | 'full' }
  | { type: 'join' }
  | { type: 'settings' }

export interface PluginManifest {
  id: string
  name: string
  version: string
  author: string
  kind: 'official' | 'community'
  icon: string
  description: string
  surfaces: PluginSurface[]
  permissions: Permission[]
  storage: { scope: 'community'; quotaBytes: number }
  configSchema: Record<string, unknown>
  visibility: { default: ContentVisibility; max: ContentVisibility }
  supportsAnonymous: boolean
  core: boolean
}

export interface Content {
  id: string
  communityId: string
  pluginId: string
  authorUsername: string
  anonymous: boolean
  visibility: ContentVisibility
  body: string
  media: string[]
  createdAt: number
  editedAt: number | null
  hiddenAt: number | null
}

export interface ContentView {
  id: string
  communityId: string
  pluginId: string
  authorUsername: string | null
  anonymous: boolean
  mine: boolean
  visibility: ContentVisibility
  body: string
  media: string[]
  createdAt: number
  editedAt: number | null
  hiddenAt: number | null
}

export interface InviteCode {
  code: string
  communityId: string
  createdBy: string
  expiresAt: number
  maxUses: number
  uses: number
}

export interface SiteInvite {
  code: string
  createdBy: string
  expiresAt: number
  maxUses: number
  uses: number
}

export interface DMRelation {
  pair: string
  originCommunityId: string
  createdAt: number
}

export interface DMMessage {
  id: string
  from: string
  body: string
  ts: number
}

export interface DMThread {
  id: string
  a: string
  b: string
  createdAt: number
  lastMessageAt: number
}

export interface Prefs {
  theme: PrefTheme
  density: PrefDensity
  perCommunity: Record<string, { theme?: PrefTheme; density?: PrefDensity; hiddenModules?: string[] }>
}

export interface Report {
  id: string
  communityId: string
  pluginId: string
  contentId: string
  reporter: string
  reason: string
  status: 'open' | 'resolved'
  createdAt: number
}

export interface AuditEvent {
  id: string
  scope: 'site' | 'community'
  communityId?: string
  actor: string
  action: string
  targetType: string
  targetId: string
  meta?: Record<string, unknown>
  ts: number
}

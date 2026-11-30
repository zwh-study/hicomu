import { randomUUID } from 'node:crypto'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'

import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  type SiteAnnouncement,
} from './announcement-shared'

/**
 * One site-wide announcement, shown as a themed popup until each viewer dismisses the
 * current revision. `updatedAt` is the revision key: editing the announcement shows it
 * again, toggling enabled off hides it everywhere.
 */
export type { SiteAnnouncement } from './announcement-shared'
export { ANNOUNCEMENT_BODY_MAX, ANNOUNCEMENT_TITLE_MAX } from './announcement-shared'

interface AnnouncementFile {
  version: 1
  announcement: SiteAnnouncement | null
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

function normalize(raw: unknown): AnnouncementFile {
  if (typeof raw !== 'object' || raw === null) return { version: 1, announcement: null }
  const item = (raw as { announcement?: unknown }).announcement
  if (typeof item !== 'object' || item === null) return { version: 1, announcement: null }
  const { id, title, body, enabled, updatedAt, updatedBy } = item as Partial<SiteAnnouncement>
  if (
    typeof id !== 'string' ||
    !isText(title, ANNOUNCEMENT_TITLE_MAX) ||
    !isText(body, ANNOUNCEMENT_BODY_MAX) ||
    typeof enabled !== 'boolean' ||
    typeof updatedAt !== 'number' ||
    typeof updatedBy !== 'string'
  ) {
    return { version: 1, announcement: null }
  }
  return {
    version: 1,
    announcement: { id, title: title.trim(), body, enabled, updatedAt, updatedBy },
  }
}

async function load(): Promise<AnnouncementFile> {
  return normalize(await readJson<unknown>(p.announcement(), { version: 1, announcement: null }))
}

/** The public popup payload: disabled or absent announcements return null. */
export async function activeAnnouncement(): Promise<SiteAnnouncement | null> {
  const { announcement } = await load()
  return announcement?.enabled ? announcement : null
}

/** Admin editor gets the draft too, including a disabled one. */
export async function getAnnouncement(): Promise<SiteAnnouncement | null> {
  return (await load()).announcement
}

export async function saveAnnouncement(input: {
  actor: string
  title: unknown
  body: unknown
  enabled: unknown
}): Promise<SiteAnnouncement> {
  const title = typeof input.title === 'string' ? input.title : ''
  const body = typeof input.body === 'string' ? input.body : ''
  if (!isText(title, ANNOUNCEMENT_TITLE_MAX)) throw new Error('invalid_title')
  if (!isText(body, ANNOUNCEMENT_BODY_MAX)) throw new Error('invalid_body')
  const enabled = input.enabled === true
  return withLock(p.announcement(), async () => {
    const now = Date.now()
    const announcement: SiteAnnouncement = {
      id: randomUUID(),
      title: title.trim(),
      body,
      enabled,
      updatedAt: now,
      updatedBy: input.actor,
    }
    await writeJsonAtomic(p.announcement(), { version: 1, announcement })
    return announcement
  })
}

/** Migration-only: keep an existing announcement untouched. */
export async function importAnnouncementLegacy(input: {
  title: string
  body: string
  updatedAt: number
  updatedBy: string
}): Promise<boolean> {
  return withLock(p.announcement(), async () => {
    if ((await load()).announcement) return false
    await writeJsonAtomic(p.announcement(), {
      version: 1,
      announcement: {
        id: `legacy-${input.updatedAt}`,
        title: input.title.slice(0, ANNOUNCEMENT_TITLE_MAX),
        body: input.body.slice(0, ANNOUNCEMENT_BODY_MAX),
        // A migrated farewell should not ambush every reader on first boot; the admin
        // can publish it from 设置 after reviewing.
        enabled: false,
        updatedAt: input.updatedAt,
        updatedBy: input.updatedBy,
      },
    })
    return true
  })
}

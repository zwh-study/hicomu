/** Client-safe announcement shape and limits (no node imports). */
export interface SiteAnnouncement {
  id: string
  title: string
  body: string
  enabled: boolean
  updatedAt: number
  updatedBy: string
}

export const ANNOUNCEMENT_TITLE_MAX = 80
export const ANNOUNCEMENT_BODY_MAX = 4000

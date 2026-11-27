import { appendJsonl, readJsonl } from './store'
import { p } from './paths'
import { id } from './ids'
import type { AuditEvent } from './types'

const MAX_EVENTS = 10_000

export async function appendCommunityAudit(
  communityId: string,
  event: Omit<AuditEvent, 'id' | 'scope' | 'communityId' | 'ts'>,
): Promise<void> {
  await appendJsonl(p.communityAudit(communityId), {
    ...event,
    id: id(),
    scope: 'community',
    communityId,
    ts: Date.now(),
  })
}

export async function appendSiteAudit(
  event: Omit<AuditEvent, 'id' | 'scope' | 'ts'>,
): Promise<void> {
  await appendJsonl(p.siteAudit(), { ...event, id: id(), scope: 'site', ts: Date.now() })
}

export async function listCommunityAudit(communityId: string, limit = 100): Promise<AuditEvent[]> {
  const events = await readJsonl<AuditEvent>(p.communityAudit(communityId))
  return events.slice(-limit).reverse()
}

export async function listSiteAudit(limit = 100): Promise<AuditEvent[]> {
  const events = await readJsonl<AuditEvent>(p.siteAudit())
  return events.slice(-MAX_EVENTS).slice(-limit).reverse()
}

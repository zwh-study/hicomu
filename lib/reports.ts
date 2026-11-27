import { appendCommunityAudit } from './audit'
import { getCommunityById } from './communities'
import { id } from './ids'
import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'
import type { Report } from './types'

type ReportsFile = { reports: Report[] }

const DEFAULT_LIST_LIMIT = 100
const MAX_REASON_LENGTH = 500

function requireText(value: string, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`invalid_${field}`)
  return value.trim()
}

/**
 * Reports now live in one JSON file that only ever grows. Reads are capped so a
 * moderation view never pulls an unbounded list into memory; the newest N win.
 */
async function load(): Promise<ReportsFile> {
  return readJson<ReportsFile>(p.reports(), { reports: [] })
}

export async function createReport(input: {
  communityId: string
  pluginId: string
  contentId: string
  reporter: string
  reason: string
}): Promise<Report> {
  const communityId = requireText(input.communityId, 'community_id')
  const pluginId = requireText(input.pluginId, 'plugin_id')
  const contentId = requireText(input.contentId, 'content_id')
  const reporter = requireText(input.reporter, 'reporter')
  const reason = requireText(input.reason, 'reason').slice(0, MAX_REASON_LENGTH)

  // Hidden communities are treated as gone: nothing should be reportable in one.
  const community = await getCommunityById(communityId)
  if (!community || community.hiddenAt !== null) throw new Error('community_not_found')

  return withLock(p.reports(), async () => {
    const data = await load()
    const report: Report = {
      id: id(),
      communityId,
      pluginId,
      contentId,
      reporter,
      reason,
      status: 'open',
      createdAt: Date.now(),
    }
    data.reports.push(report)
    await writeJsonAtomic(p.reports(), data)
    return report
  })
}

export async function listReports(communityId: string, limit = DEFAULT_LIST_LIMIT): Promise<Report[]> {
  const capped = Math.max(0, Math.floor(limit))
  const data = await load()
  return data.reports
    .map((report, index) => ({ report, index }))
    .filter((entry) => entry.report.communityId === communityId)
    // Array#sort is stable, but same-millisecond creations would otherwise come back
    // oldest-first, so break ties by insertion order (later insert = newer).
    .sort((left, right) => right.report.createdAt - left.report.createdAt || right.index - left.index)
    .slice(0, capped)
    .map((entry) => entry.report)
}

/**
 * Unbounded lookup for a single report. `listReports` is capped (it feeds a moderation
 * view), so using it as an ownership check would make a report older than the cap
 * impossible to resolve. This scans the whole file and never caps.
 */
export async function getReportById(communityId: string, reportId: string): Promise<Report | null> {
  const data = await load()
  return (
    data.reports.find((report) => report.communityId === communityId && report.id === reportId) ?? null
  )
}

/** Resolving an already-resolved report is a no-op, not an error. */
export async function resolveReport(reportId: string, actor: string): Promise<void> {
  await withLock(p.reports(), async () => {
    const data = await load()
    const report = data.reports.find((item) => item.id === reportId)
    if (!report) throw new Error('report_not_found')
    if (report.status === 'resolved') return
    report.status = 'resolved'
    await writeJsonAtomic(p.reports(), data)
    await appendCommunityAudit(report.communityId, {
      actor,
      action: 'report.resolve',
      targetType: 'report',
      targetId: report.id,
    })
  })
}

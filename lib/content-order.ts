import { appendCommunityAudit } from './audit'
import { p } from './paths'
import { loadCommunityManifest, saveCommunityManifest } from './plugins/host'
import { withLock } from './store'

export type OrderablePluginId = 'blog' | 'qa' | 'programs'

const ORDERABLE_SET = new Set<string>(['blog', 'qa', 'programs'])
const MAX_ORDER_ITEMS = 500

export function isOrderablePluginId(value: unknown): value is OrderablePluginId {
  return typeof value === 'string' && ORDERABLE_SET.has(value)
}

export function parseOrderIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length > MAX_ORDER_ITEMS) throw new Error('invalid_order')
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') throw new Error('invalid_order')
    const trimmed = item.trim()
    if (!trimmed || trimmed.length > 128) throw new Error('invalid_order')
    if (seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

/**
 * Place manually ordered items first in their exact saved sequence, followed by any
 * remaining items (such as newly published posts) in their original relative order.
 */
export function applyManualOrder<T extends { id: string }>(
  items: T[],
  order: readonly string[] | undefined,
): T[] {
  if (!order || order.length === 0 || items.length <= 1) return items
  const rank = new Map<string, number>()
  order.forEach((id, index) => rank.set(id, index))
  const ordered: T[] = []
  const rest: T[] = []
  for (const item of items) {
    if (rank.has(item.id)) ordered.push(item)
    else rest.push(item)
  }
  ordered.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
  return [...ordered, ...rest]
}

export async function getSpaceContentOrder(
  spaceId: string,
  pluginId: OrderablePluginId,
): Promise<string[]> {
  try {
    const manifest = await loadCommunityManifest(spaceId)
    const list = manifest.contentOrder?.[pluginId]
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export async function saveSpaceContentOrder(
  spaceId: string,
  pluginId: OrderablePluginId,
  rawIds: unknown,
  actor: string,
): Promise<string[]> {
  const ids = parseOrderIds(rawIds)
  await withLock(p.spaceManifest(spaceId), async () => {
    const manifest = await loadCommunityManifest(spaceId)
    const next = { ...(manifest.contentOrder ?? {}) }
    if (ids.length === 0) {
      delete next[pluginId]
    } else {
      next[pluginId] = ids
    }
    if (Object.keys(next).length === 0) {
      delete manifest.contentOrder
    } else {
      manifest.contentOrder = next
    }
    await saveCommunityManifest(spaceId, manifest)
  })
  await appendCommunityAudit(spaceId, {
    actor,
    action: 'content_order.update',
    targetType: 'content_order',
    targetId: pluginId,
    meta: { count: ids.length },
  })
  return ids
}

import { apiError, assertSameOrigin, json } from '../../../../lib/http'
import { requireUserFromRequest } from '../../../../lib/session'
import { getMembership, getSpaceById } from '../../../../lib/communities'
import { homeAccess } from '../../../../lib/visibility'
import {
  emitRoomEvent,
  leavePluginRoom,
  subscribePluginRoom,
  upsertRoomPresence,
} from '../../../../lib/plugin-room'
import type { User } from '../../../../lib/types'

async function canAccessRoomSpace(spaceId: string, user: User): Promise<boolean> {
  if (spaceId === `personal:${user.username}`) return true
  const space = await getSpaceById(spaceId)
  if (!space || space.hiddenAt) return false
  if (space.kind === 'explore') return true
  if (space.kind === 'home') {
    const access = await homeAccess(space, user)
    return access !== 'none'
  }
  if (space.visibility === 'public') return true
  const membership = await getMembership(space.id, user.username)
  return Boolean(membership)
}

/**
 * SSE stream for a plugin's real-time room (`hic.room`).
 * Pushes initial participant snapshot plus live `presence`, `leave`, and `event` updates.
 */
export async function GET(request: Request) {
  let user: User
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  const url = new URL(request.url)
  const spaceId = (url.searchParams.get('spaceId') || '').trim()
  const pluginId = (url.searchParams.get('pluginId') || '').trim()
  if (!spaceId || !pluginId) return apiError('invalid_input', '缺少 spaceId 或 pluginId', 400)

  if (!(await canAccessRoomSpace(spaceId, user))) {
    return apiError('forbidden', '没有访问该空间房间的权限', 403)
  }

  const encoder = new TextEncoder()
  let cleanup: (() => void) | null = null

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (eventName: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          // Closed
        }
      }

      const { snapshot, unsubscribe } = subscribePluginRoom(spaceId, pluginId, (ev) => {
        send(ev.type, ev)
      })
      send('snapshot', { type: 'snapshot', ts: Date.now(), participants: snapshot })

      const keepalive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'))
        } catch {
          // Closed
        }
      }, 12_000)

      cleanup = () => {
        clearInterval(keepalive)
        unsubscribe()
        leavePluginRoom(spaceId, pluginId, user.username)
        try {
          controller.close()
        } catch {
          // Already closed
        }
      }

      request.signal.addEventListener('abort', () => cleanup?.(), { once: true })
    },
    cancel() {
      cleanup?.()
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  })
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  let user: User
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  let body: {
    spaceId?: unknown
    pluginId?: unknown
    action?: unknown
    state?: unknown
    eventType?: unknown
    payload?: unknown
  }
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as typeof body
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const spaceId = typeof body.spaceId === 'string' ? body.spaceId.trim() : ''
  const pluginId = typeof body.pluginId === 'string' ? body.pluginId.trim() : ''
  if (!spaceId || !pluginId) return apiError('invalid_input', '缺少 spaceId 或 pluginId', 400)

  if (!(await canAccessRoomSpace(spaceId, user))) {
    return apiError('forbidden', '没有访问该空间房间的权限', 403)
  }

  try {
    if (body.action === 'presence') {
      const participants = upsertRoomPresence({
        spaceId,
        pluginId,
        user,
        state: body.state,
      })
      return json({ ok: true, participants })
    }
    if (body.action === 'leave') {
      leavePluginRoom(spaceId, pluginId, user.username)
      return json({ ok: true })
    }
    if (body.action === 'emit') {
      const eventType = typeof body.eventType === 'string' && body.eventType.trim() ? body.eventType.trim() : 'message'
      emitRoomEvent({
        spaceId,
        pluginId,
        user,
        eventType,
        payload: body.payload,
      })
      return json({ ok: true })
    }
    return apiError('invalid_input', '未知 action', 400)
  } catch (err) {
    if ((err as Error).message === 'payload_too_large') {
      return apiError('too_large', '房间数据超过 4KB 限制', 413)
    }
    return apiError('internal_error', '房间操作失败', 500)
  }
}

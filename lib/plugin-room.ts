/**
 * In-memory real-time room state & ephemeral event bus for HiComu plugins (`hic.room`).
 *
 * Each `(spaceId, pluginId)` pair has an isolated room where:
 *   - Every participant owns their own presence slot keyed by `username` (no last-write-wins overwrites).
 *   - Stale participants automatically expire after `PRESENCE_TTL_MS` (45s).
 *   - Ephemeral events (`emit`) are broadcast instantaneously over SSE to all active subscribers.
 */

export interface RoomParticipant {
  username: string
  displayName: string
  avatarColor: string
  avatarImage: string | null
  state: Record<string, unknown>
  updatedAt: number
}

export interface RoomBroadcastEvent {
  type: 'snapshot' | 'presence' | 'leave' | 'event'
  roomKey: string
  ts: number
  participants?: RoomParticipant[]
  participant?: RoomParticipant
  username?: string
  eventType?: string
  payload?: unknown
  from?: {
    username: string
    displayName: string
    avatarColor: string
    avatarImage: string | null
  }
}

type RoomListener = (ev: RoomBroadcastEvent) => void

interface RoomEntry {
  participants: Map<string, RoomParticipant>
  listeners: Set<RoomListener>
}

const PRESENCE_TTL_MS = 45_000
const MAX_PARTICIPANTS = 64
const MAX_PAYLOAD_BYTES = 4096

const g = globalThis as typeof globalThis & {
  __hicomuPluginRooms?: Map<string, RoomEntry>
}

function getRooms(): Map<string, RoomEntry> {
  if (!g.__hicomuPluginRooms) g.__hicomuPluginRooms = new Map()
  return g.__hicomuPluginRooms
}

export function roomKeyOf(spaceId: string, pluginId: string): string {
  return `${spaceId}::${pluginId}`
}

function getOrCreateRoom(roomKey: string): RoomEntry {
  const rooms = getRooms()
  let entry = rooms.get(roomKey)
  if (!entry) {
    entry = { participants: new Map(), listeners: new Set() }
    rooms.set(roomKey, entry)
  }
  return entry
}

function pruneExpired(room: RoomEntry, now = Date.now()): void {
  for (const [uname, p] of room.participants) {
    if (now - p.updatedAt > PRESENCE_TTL_MS) {
      room.participants.delete(uname)
    }
  }
}

function sanitizeJsonValue(raw: unknown, maxBytes = MAX_PAYLOAD_BYTES): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const serialized = JSON.stringify(raw)
  if (serialized.length > maxBytes) throw new Error('payload_too_large')
  return JSON.parse(serialized) as Record<string, unknown>
}

function broadcast(room: RoomEntry, ev: RoomBroadcastEvent): void {
  for (const listener of room.listeners) {
    try {
      listener(ev)
    } catch {
      // Ignore individual broken subscriber streams.
    }
  }
}

export function getRoomSnapshot(spaceId: string, pluginId: string): RoomParticipant[] {
  const key = roomKeyOf(spaceId, pluginId)
  const room = getRooms().get(key)
  if (!room) return []
  pruneExpired(room)
  return [...room.participants.values()]
}

export function subscribePluginRoom(
  spaceId: string,
  pluginId: string,
  listener: RoomListener,
): { snapshot: RoomParticipant[]; unsubscribe: () => void } {
  const key = roomKeyOf(spaceId, pluginId)
  const room = getOrCreateRoom(key)
  pruneExpired(room)
  room.listeners.add(listener)
  return {
    snapshot: [...room.participants.values()],
    unsubscribe: () => {
      room.listeners.delete(listener)
      if (room.listeners.size === 0 && room.participants.size === 0) {
        getRooms().delete(key)
      }
    },
  }
}

export function upsertRoomPresence(input: {
  spaceId: string
  pluginId: string
  user: {
    username: string
    displayName: string
    avatarColor: string
    avatarImage?: string | null
  }
  state: unknown
}): RoomParticipant[] {
  const key = roomKeyOf(input.spaceId, input.pluginId)
  const room = getOrCreateRoom(key)
  const now = Date.now()
  pruneExpired(room, now)

  if (!room.participants.has(input.user.username) && room.participants.size >= MAX_PARTICIPANTS) {
    // Evict oldest participant if full
    let oldestKey: string | null = null
    let oldestTs = Infinity
    for (const [k, v] of room.participants) {
      if (v.updatedAt < oldestTs) {
        oldestTs = v.updatedAt
        oldestKey = k
      }
    }
    if (oldestKey) room.participants.delete(oldestKey)
  }

  const cleanState = sanitizeJsonValue(input.state)
  const participant: RoomParticipant = {
    username: input.user.username,
    displayName: input.user.displayName,
    avatarColor: input.user.avatarColor,
    avatarImage: input.user.avatarImage ?? null,
    state: cleanState,
    updatedAt: now,
  }
  room.participants.set(input.user.username, participant)

  const list = [...room.participants.values()]
  broadcast(room, {
    type: 'presence',
    roomKey: key,
    ts: now,
    participant,
    participants: list,
  })
  return list
}

export function leavePluginRoom(spaceId: string, pluginId: string, username: string): void {
  const key = roomKeyOf(spaceId, pluginId)
  const room = getRooms().get(key)
  if (!room) return
  if (room.participants.delete(username)) {
    const now = Date.now()
    broadcast(room, {
      type: 'leave',
      roomKey: key,
      ts: now,
      username,
      participants: [...room.participants.values()],
    })
  }
  if (room.listeners.size === 0 && room.participants.size === 0) {
    getRooms().delete(key)
  }
}

export function emitRoomEvent(input: {
  spaceId: string
  pluginId: string
  user: {
    username: string
    displayName: string
    avatarColor: string
    avatarImage?: string | null
  }
  eventType: string
  payload: unknown
}): void {
  const key = roomKeyOf(input.spaceId, input.pluginId)
  const room = getOrCreateRoom(key)
  const serialized = JSON.stringify(input.payload ?? null)
  if (serialized.length > MAX_PAYLOAD_BYTES) throw new Error('payload_too_large')
  const cleanPayload = serialized ? (JSON.parse(serialized) as unknown) : null

  broadcast(room, {
    type: 'event',
    roomKey: key,
    ts: Date.now(),
    eventType: input.eventType.slice(0, 48),
    payload: cleanPayload,
    from: {
      username: input.user.username,
      displayName: input.user.displayName,
      avatarColor: input.user.avatarColor,
      avatarImage: input.user.avatarImage ?? null,
    },
  })
}

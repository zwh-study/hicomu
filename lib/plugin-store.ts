import { p } from './paths'
import { readJson, withLock, writeJsonAtomic } from './store'

/**
 * Per-space KV storage for community plugins.
 *
 * The iframe never touches the filesystem. Every read/write goes through the host RPC,
 * which resolves the space from the URL and the plugin from the install — the box cannot
 * choose either. One namespace per space × plugin, so the same plugin installed in two
 * communities cannot read across them.
 */

export const PLUGIN_STORE_MAX_BYTES = 1024 * 1024
export const PLUGIN_STORE_VALUE_MAX_BYTES = 256 * 1024
export const PLUGIN_STORE_KEYS_MAX = 1000
export const PLUGIN_STORE_KEY_MAX = 64

const SPACE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USERNAME_RE = /^[a-z0-9_]{3,24}$/
const PLUGIN_ID_RE = /^cp-[a-f0-9]{12}$/

type StoreFile = { version: 1; values: Record<string, string> }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertIds(spaceId: string, pluginId: string): string {
  if (!SPACE_ID_RE.test(spaceId)) throw new Error('invalid_space_id')
  if (!PLUGIN_ID_RE.test(pluginId)) throw new Error('invalid_plugin_id')
  return p.spacePluginStore(spaceId, pluginId)
}

function assertPersonalIds(username: string, pluginId: string): string {
  if (!USERNAME_RE.test(username)) throw new Error('invalid_username')
  if (!PLUGIN_ID_RE.test(pluginId)) throw new Error('invalid_plugin_id')
  return p.personalPluginStore(username, pluginId)
}

export function validStoreKey(key: unknown): key is string {
  if (typeof key !== 'string' || key === '') return false
  if ([...key].length > PLUGIN_STORE_KEY_MAX) return false
  if (/[\u0000-\u001f]/.test(key)) return false
  // Null-prototype objects already make these safe; rejecting them keeps the stored
  // shape readable and avoids surprising plugin authors.
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype'
}

function nullValues(): Record<string, string> {
  return Object.create(null) as Record<string, string>
}

function normalize(raw: unknown): StoreFile {
  const out: StoreFile = { version: 1, values: nullValues() }
  if (!isRecord(raw) || !isRecord(raw.values)) return out
  for (const [key, value] of Object.entries(raw.values)) {
    if (validStoreKey(key) && typeof value === 'string') out.values[key] = value
  }
  return out
}

async function load(file: string): Promise<StoreFile> {
  return normalize(await readJson<unknown>(file, { version: 1, values: {} }))
}

async function save(file: string, store: StoreFile): Promise<void> {
  await writeJsonAtomic(file, store)
}

function bytesOf(values: Record<string, string>): number {
  let total = 0
  for (const [key, value] of Object.entries(values)) {
    total += Buffer.byteLength(key, 'utf8') + Buffer.byteLength(value, 'utf8')
  }
  return total
}

export async function getPersonalPluginValue(
  username: string,
  pluginId: string,
  key: string,
): Promise<string | null> {
  if (!validStoreKey(key)) throw new Error('invalid_key')
  const file = assertPersonalIds(username, pluginId)
  const store = await load(file)
  return Object.prototype.hasOwnProperty.call(store.values, key) ? store.values[key] : null
}

export async function setPersonalPluginValue(input: {
  username: string
  pluginId: string
  key: string
  value: string
}): Promise<{ used: number; max: number }> {
  const file = assertPersonalIds(input.username, input.pluginId)
  if (!validStoreKey(input.key)) throw new Error('invalid_key')
  if (typeof input.value !== 'string') throw new Error('invalid_value')
  if (Buffer.byteLength(input.value, 'utf8') > PLUGIN_STORE_VALUE_MAX_BYTES) {
    throw new Error('value_too_large')
  }
  return withLock(file, async () => {
    const store = await load(file)
    const previous = Object.prototype.hasOwnProperty.call(store.values, input.key)
      ? Buffer.byteLength(input.key, 'utf8') + Buffer.byteLength(store.values[input.key], 'utf8')
      : 0
    const next = bytesOf({ [input.key]: input.value })
    const used = bytesOf(store.values) - previous + next
    if (used > PLUGIN_STORE_MAX_BYTES) throw new Error('store_quota')
    const keyCount =
      Object.keys(store.values).length +
      (Object.prototype.hasOwnProperty.call(store.values, input.key) ? 0 : 1)
    if (keyCount > PLUGIN_STORE_KEYS_MAX) throw new Error('store_quota')
    store.values[input.key] = input.value
    await save(file, store)
    return { used, max: PLUGIN_STORE_MAX_BYTES }
  })
}

export async function removePersonalPluginValue(
  username: string,
  pluginId: string,
  key: string,
): Promise<{ ok: true }> {
  if (!validStoreKey(key)) throw new Error('invalid_key')
  const file = assertPersonalIds(username, pluginId)
  await withLock(file, async () => {
    const store = await load(file)
    if (!Object.prototype.hasOwnProperty.call(store.values, key)) return
    delete store.values[key]
    await save(file, store)
  })
  return { ok: true }
}

export async function clearPersonalPluginStore(
  username: string,
  pluginId: string,
): Promise<{ ok: true }> {
  const file = assertPersonalIds(username, pluginId)
  await withLock(file, async () => {
    await save(file, { version: 1, values: nullValues() })
  })
  return { ok: true }
}

export async function personalPluginStoreUsage(
  username: string,
  pluginId: string,
): Promise<{ used: number; max: number; keys: number }> {
  const file = assertPersonalIds(username, pluginId)
  const store = await load(file)
  return { used: bytesOf(store.values), max: PLUGIN_STORE_MAX_BYTES, keys: Object.keys(store.values).length }
}

export async function getPluginValue(
  spaceId: string,
  pluginId: string,
  key: string,
): Promise<string | null> {
  if (!validStoreKey(key)) throw new Error('invalid_key')
  const file = assertIds(spaceId, pluginId)
  const store = await load(file)
  return Object.prototype.hasOwnProperty.call(store.values, key) ? store.values[key] : null
}

export async function setPluginValue(input: {
  spaceId: string
  pluginId: string
  key: string
  value: string
}): Promise<{ used: number; max: number }> {
  const file = assertIds(input.spaceId, input.pluginId)
  if (!validStoreKey(input.key)) throw new Error('invalid_key')
  if (typeof input.value !== 'string') throw new Error('invalid_value')
  if (Buffer.byteLength(input.value, 'utf8') > PLUGIN_STORE_VALUE_MAX_BYTES) {
    throw new Error('value_too_large')
  }
  return withLock(file, async () => {
    const store = await load(file)
    const previous = Object.prototype.hasOwnProperty.call(store.values, input.key)
      ? Buffer.byteLength(input.key, 'utf8') + Buffer.byteLength(store.values[input.key], 'utf8')
      : 0
    const next = bytesOf({ [input.key]: input.value })
    const used = bytesOf(store.values) - previous + next
    if (used > PLUGIN_STORE_MAX_BYTES) throw new Error('store_quota')
    if (!Object.prototype.hasOwnProperty.call(store.values, input.key)) {
      if (Object.keys(store.values).length >= PLUGIN_STORE_KEYS_MAX) throw new Error('store_quota')
    }
    store.values[input.key] = input.value
    await save(file, store)
    return { used, max: PLUGIN_STORE_MAX_BYTES }
  })
}

export async function removePluginValue(
  spaceId: string,
  pluginId: string,
  key: string,
): Promise<{ used: number; max: number }> {
  const file = assertIds(spaceId, pluginId)
  if (!validStoreKey(key)) throw new Error('invalid_key')
  return withLock(file, async () => {
    const store = await load(file)
    delete store.values[key]
    await save(file, store)
    return { used: bytesOf(store.values), max: PLUGIN_STORE_MAX_BYTES }
  })
}

export async function clearPluginStore(
  spaceId: string,
  pluginId: string,
): Promise<{ used: number; max: number }> {
  const file = assertIds(spaceId, pluginId)
  return withLock(file, async () => {
    const store: StoreFile = { version: 1, values: nullValues() }
    await save(file, store)
    return { used: 0, max: PLUGIN_STORE_MAX_BYTES }
  })
}

export async function pluginStoreUsage(
  spaceId: string,
  pluginId: string,
): Promise<{ used: number; max: number; keys: number }> {
  const file = assertIds(spaceId, pluginId)
  const store = await load(file)
  return { used: bytesOf(store.values), max: PLUGIN_STORE_MAX_BYTES, keys: Object.keys(store.values).length }
}

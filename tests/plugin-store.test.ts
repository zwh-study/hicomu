import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  PLUGIN_STORE_MAX_BYTES,
  PLUGIN_STORE_VALUE_MAX_BYTES,
  clearPluginStore,
  getPluginValue,
  pluginStoreUsage,
  removePluginValue,
  setPluginValue,
} from '../lib/plugin-store'

let dir: string
const SPACE_A = '11111111-1111-4111-8111-111111111111'
const SPACE_B = '22222222-2222-4222-8222-222222222222'
const PLUGIN = 'cp-0123456789ab'

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-plugin-store-'))
  process.env.HICOMU_DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

describe('community plugin storage', () => {
  it('isolates the same plugin between two spaces', async () => {
    await setPluginValue({ spaceId: SPACE_A, pluginId: PLUGIN, key: 'k', value: 'a' })
    expect(await getPluginValue(SPACE_A, PLUGIN, 'k')).toBe('a')
    expect(await getPluginValue(SPACE_B, PLUGIN, 'k')).toBeNull()
    await setPluginValue({ spaceId: SPACE_B, pluginId: PLUGIN, key: 'k', value: 'b' })
    expect(await getPluginValue(SPACE_A, PLUGIN, 'k')).toBe('a')
    expect(await getPluginValue(SPACE_B, PLUGIN, 'k')).toBe('b')
  })

  it('removes, clears and reports usage', async () => {
    await setPluginValue({ spaceId: SPACE_A, pluginId: PLUGIN, key: 'a', value: '1' })
    await setPluginValue({ spaceId: SPACE_A, pluginId: PLUGIN, key: 'b', value: '2' })
    expect((await pluginStoreUsage(SPACE_A, PLUGIN)).keys).toBe(2)
    await removePluginValue(SPACE_A, PLUGIN, 'a')
    expect(await getPluginValue(SPACE_A, PLUGIN, 'a')).toBeNull()
    await clearPluginStore(SPACE_A, PLUGIN)
    expect((await pluginStoreUsage(SPACE_A, PLUGIN)).keys).toBe(0)
  })

  it('enforces the per-value and whole-store ceilings', async () => {
    await expect(
      setPluginValue({
        spaceId: SPACE_A,
        pluginId: PLUGIN,
        key: 'big',
        value: 'x'.repeat(PLUGIN_STORE_VALUE_MAX_BYTES + 1),
      }),
    ).rejects.toThrow('value_too_large')

    const chunk = 'x'.repeat(PLUGIN_STORE_VALUE_MAX_BYTES)
    await setPluginValue({ spaceId: SPACE_A, pluginId: PLUGIN, key: 'one', value: chunk })
    await setPluginValue({ spaceId: SPACE_A, pluginId: PLUGIN, key: 'two', value: chunk })
    await setPluginValue({ spaceId: SPACE_A, pluginId: PLUGIN, key: 'three', value: chunk })
    await expect(
      setPluginValue({ spaceId: SPACE_A, pluginId: PLUGIN, key: 'four', value: chunk }),
    ).rejects.toThrow('store_quota')
    expect((await pluginStoreUsage(SPACE_A, PLUGIN)).max).toBe(PLUGIN_STORE_MAX_BYTES)
  })

  it('rejects unsafe or invalid keys', async () => {
    await expect(getPluginValue(SPACE_A, PLUGIN, '__proto__')).rejects.toThrow('invalid_key')
    await expect(getPluginValue(SPACE_A, PLUGIN, '')).rejects.toThrow('invalid_key')
    await expect(getPluginValue(SPACE_A, 'not-a-plugin', 'k')).rejects.toThrow('invalid_plugin_id')
  })
})

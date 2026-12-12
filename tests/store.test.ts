import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendJsonl, readJson, readJsonl, withLock, writeJsonAtomic } from '../lib/store'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-store-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('store', () => {
  it('reads a missing file as fallback and writes atomically', async () => {
    const file = path.join(dir, 'a.json')
    expect(await readJson(file, { n: 0 })).toEqual({ n: 0 })
    await writeJsonAtomic(file, { n: 1 })
    expect(await readJson(file, { n: 0 })).toEqual({ n: 1 })
  })

  it('appends and replays jsonl', async () => {
    const file = path.join(dir, 'events.jsonl')
    await appendJsonl(file, { type: 'a' })
    await appendJsonl(file, { type: 'b' })
    expect(await readJsonl(file)).toEqual([{ type: 'a' }, { type: 'b' }])
  })

  it('serializes writes on the same lock key', async () => {
    const file = path.join(dir, 'count.txt')
    await writeJsonAtomic(file, { n: 0 })
    await Promise.all(
      Array.from({ length: 20 }, () =>
        withLock(file, async () => {
          const current = await readJson<{ n: number }>(file, { n: 0 })
          await writeJsonAtomic(file, { n: current.n + 1 })
        }),
      ),
    )
    expect(await readJson(file, { n: 0 })).toEqual({ n: 20 })
  })
})

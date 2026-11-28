#!/usr/bin/env node
/**
 * M1.5 data migration: Community → Space.
 *
 *   HICOMU_DATA_DIR=/path/to/data node scripts/migrate-spaces.mjs
 *
 * One-time rewrite, idempotent:
 *   · communities.json      → spaces.json (adds kind: 'community')
 *   · communities/<id>/     → spaces/<id>/
 *   · community-invites.json → space-invites.json
 *   · communityId / originCommunityId / perCommunity keys → space* / perSpace
 *     (members.json, content/*.jsonl, audits, reports, join requests, prefs, dm relations)
 *
 * It leaves `*.pre-spaces` backups beside the originals. Stop the server before running:
 * a process that already has a file open would keep writing to the old path.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'

const DATA = process.env.HICOMU_DATA_DIR
  ? path.resolve(process.env.HICOMU_DATA_DIR)
  : path.resolve(process.cwd(), 'data')

async function exists(target) {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw error
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8')
}

/** Rename a → b; if b exists, keep b and move a aside as a backup. */
async function moveAside(from, to) {
  if (!(await exists(from))) return
  if (await exists(to)) {
    await fs.rename(from, `${from}.pre-spaces`)
    return
  }
  await fs.mkdir(path.dirname(to), { recursive: true })
  await fs.rename(from, to)
}

const KEY_MAP = {
  communityId: 'spaceId',
  originCommunityId: 'originSpaceId',
  perCommunity: 'perSpace',
}

function transform(value) {
  if (Array.isArray(value)) return value.map(transform)
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [key, raw] of Object.entries(value)) {
    out[KEY_MAP[key] ?? key] = transform(raw)
  }
  return out
}

async function rewriteFile(file) {
  const raw = await fs.readFile(file, 'utf8')
  let next
  if (file.endsWith('.jsonl')) {
    next = raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.stringify(transform(JSON.parse(line))))
      .join('\n')
    if (raw.endsWith('\n') && next) next += '\n'
  } else {
    next = JSON.stringify(transform(JSON.parse(raw)), null, 2)
  }
  if (next !== raw) {
    await fs.writeFile(file, next, 'utf8')
    return 1
  }
  return 0
}

async function walk(dir, out) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.name.endsWith('.pre-spaces')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(full, out)
    } else if (entry.name.endsWith('.json') || entry.name.endsWith('.jsonl')) {
      out.push(full)
    }
  }
}

async function main() {
  if (!(await exists(DATA))) throw new Error(`data directory not found: ${DATA}`)

  // --- 1. index file -------------------------------------------------------
  const oldIndex = path.join(DATA, 'communities.json')
  const newIndex = path.join(DATA, 'spaces.json')
  const spaces = (await readJson(newIndex, { spaces: [] })).spaces ?? []
  const seen = new Set(spaces.map((space) => space.id))
  const old = (await readJson(oldIndex, { communities: [] })).communities ?? []
  for (const community of old) {
    if (!seen.has(community.id)) {
      spaces.push({ ...community, kind: community.kind ?? 'community' })
      seen.add(community.id)
    }
  }
  for (const space of spaces) if (!space.kind) space.kind = 'community'
  if (spaces.length > 0 || (await exists(newIndex))) await writeJson(newIndex, { spaces })
  if (await exists(oldIndex)) await fs.rename(oldIndex, `${oldIndex}.pre-spaces`)

  // --- 2. space directory --------------------------------------------------
  const oldDir = path.join(DATA, 'communities')
  const newDir = path.join(DATA, 'spaces')
  if (await exists(oldDir)) {
    if (!(await exists(newDir))) {
      await fs.rename(oldDir, newDir)
    } else {
      for (const entry of await fs.readdir(oldDir, { withFileTypes: true })) {
        const from = path.join(oldDir, entry.name)
        const to = path.join(newDir, entry.name)
        if (!(await exists(to))) await fs.rename(from, to)
      }
      await fs.rename(oldDir, `${oldDir}.pre-spaces`)
    }
  }

  // --- 3. invite file ------------------------------------------------------
  const oldInvites = path.join(DATA, 'community-invites.json')
  const newInvites = path.join(DATA, 'space-invites.json')
  if (await exists(oldInvites)) await moveAside(oldInvites, newInvites)

  // --- 4. rewrite keys -----------------------------------------------------
  const files = []
  await walk(DATA, files)
  let rewritten = 0
  for (const file of files) {
    try {
      rewritten += await rewriteFile(file)
    } catch (error) {
      console.warn(`skip ${path.relative(DATA, file)}: ${error.message}`)
    }
  }

  console.log(
    `migrated ${DATA}: ${spaces.length} spaces, ${files.length} files scanned, ${rewritten} rewritten`,
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

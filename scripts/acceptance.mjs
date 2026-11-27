#!/usr/bin/env node
/**
 * HiComu M1 acceptance — exercises the M1 acceptance list end-to-end (design spec §10.3)
 * against a RUNNING server.
 *
 *   npm run dev              # terminal 1 (or: npm run build && npm start)
 *   npm run accept           # terminal 2 — same as: node scripts/acceptance.mjs
 *
 * Environment:
 *   HICOMU_BASE       base URL of the running server (default http://localhost:3000)
 *   HICOMU_DATA_DIR   data directory — MUST match the server's (default <repo>/data)
 *
 * Site invites are minted with scripts/mint-invite.mjs, so the server and this script
 * must share one data/ directory. The script MUTATES that directory: it registers
 * throwaway users, creates a community, and for check 7 it writes `siteRole: 'admin'`
 * into data/users.json for a user it created itself (then logs in again to pick up the
 * role). Point BOTH the server and this script at a scratch directory when the real
 * data must stay untouched:
 *
 *   HICOMU_DATA_DIR=/tmp/hicomu-accept npm run dev
 *   HICOMU_DATA_DIR=/tmp/hicomu-accept npm run accept
 *
 * Exit code: 0 when every executable check passes, 1 on any failure. Check 8 (theme
 * switch) is a documented manual step — it only prints SKIP and never fails the run.
 */
import { execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const BASE = (process.env.HICOMU_BASE ?? 'http://localhost:3000').replace(/\/+$/, '')
const DATA_DIR = process.env.HICOMU_DATA_DIR ?? path.join(repoRoot, 'data')
const PASSWORD = 'acceptance-password'

const results = []
let current = null

/** Record one failed assertion for the check in progress. */
function expect(ok, what) {
  if (!ok) current.problems.push(what)
}

/** Run one numbered check; any thrown error becomes a FAIL, never a crash. */
async function runCheck(number, name, fn) {
  current = { number, name, problems: [] }
  let detail = ''
  try {
    detail = (await fn()) ?? ''
  } catch (error) {
    current.problems.push(`unexpected error: ${error?.message ?? error}`)
  }
  const ok = current.problems.length === 0
  results.push({ number, name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${number}. ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) for (const problem of current.problems) console.log(`      · ${problem}`)
  current = null
}

async function call(pathname, { method = 'GET', cookie, body } = {}) {
  const res = await fetch(BASE + pathname, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // Non-JSON body — callers only inspect `json` when one is expected.
  }
  return { res, status: res.status, json, text }
}

/** Extract the `hicomu_session` cookie from a response's Set-Cookie headers. */
function cookieOf(res) {
  const emitted =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie') ?? ''].filter(Boolean)
  const session = emitted.find((line) => line.startsWith('hicomu_session='))
  return session ? session.split(';')[0] : null
}

/** Mint a fresh single-use site invite by running the CLI in the repo root. */
function mintSiteInvite() {
  const out = execFileSync(process.execPath, [path.join(repoRoot, 'scripts', 'mint-invite.mjs')], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, HICOMU_DATA_DIR: DATA_DIR },
  }).trim()
  if (!/^[A-Z0-9]{8,}$/.test(out)) throw new Error(`unexpected mint-invite output: ${out}`)
  return out
}

async function register(username) {
  const invite = mintSiteInvite()
  const out = await call('/api/auth/register', {
    method: 'POST',
    body: { username, password: PASSWORD, displayName: username, invite },
  })
  return { ...out, cookie: cookieOf(out.res) }
}

/**
 * Check 7 support: promote a user to site admin by editing data/users.json DIRECTLY.
 * The write is atomic (tmp + rename) so a concurrent server read never sees a half-written
 * file; the server re-reads users.json per request and a fresh login re-issues the cookie.
 */
async function makeSiteAdmin(username) {
  const file = path.join(DATA_DIR, 'users.json')
  const data = JSON.parse(await fs.readFile(file, 'utf8'))
  const user = data.users?.find((entry) => entry.username === username)
  if (!user) throw new Error(`${username} not found in ${file}`)
  user.siteRole = 'admin'
  const tmp = `${file}.tmp`
  await fs.writeFile(tmp, JSON.stringify(data, null, 2))
  await fs.rename(tmp, file)
}

async function siteAuditEntries() {
  try {
    const raw = await fs.readFile(path.join(DATA_DIR, 'site-audit.jsonl'), 'utf8')
    return raw.split('\n').filter(Boolean).map((line) => JSON.parse(line))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

async function serverReachable() {
  try {
    await fetch(BASE, { signal: AbortSignal.timeout(5_000) })
    return true
  } catch {
    return false
  }
}

const run = async () => {
  const runId = Date.now().toString(36)
  const alice = `alice_${runId}`
  const bob = `bob_${runId}`
  const eve = `eve_${runId}`

  let aliceCookie = null
  let bobCookie = null
  let communityId = null
  let inviteCode = null
  let postId = null

  await runCheck(1, 'owner creates a private community and mints an invite code', async () => {
    const aliceReg = await register(alice)
    expect(aliceReg.status === 201, `register ${alice} with a CLI-minted invite → ${aliceReg.status}`)
    expect(!!aliceReg.cookie, 'register returned no session cookie')
    aliceCookie = aliceReg.cookie

    const created = await call('/api/communities', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '验收社区', slug: `accept-${runId}`, visibility: 'private' },
    })
    expect(created.status === 201, `create community → ${created.status}`)
    communityId = created.json?.community?.id
    expect(typeof communityId === 'string', 'no community id in response')
    expect(created.json?.community?.visibility === 'private', 'community is not private')
    expect(created.json?.community?.ownerUsername === alice, 'creator is not the owner')

    const invite = await call(`/api/communities/${communityId}/invites`, {
      method: 'POST',
      cookie: aliceCookie,
      body: {},
    })
    expect(invite.status === 201, `mint community invite → ${invite.status}`)
    inviteCode = invite.json?.code
    expect(typeof inviteCode === 'string' && inviteCode.length >= 6, 'no usable invite code')
    return `community accept-${runId} is private; code ${inviteCode ?? '?'}`
  })

  await runCheck(2, 'invitee joins via the code and sees group chat + feed', async () => {
    const bobReg = await register(bob)
    expect(bobReg.status === 201, `register ${bob} → ${bobReg.status}`)
    bobCookie = bobReg.cookie
    expect(!!bobCookie, 'register returned no session cookie')

    const joined = await call(`/api/communities/${communityId}/join`, {
      method: 'POST',
      cookie: bobCookie,
      body: { code: inviteCode },
    })
    expect(joined.status === 200, `join with invite code → ${joined.status}`)

    const view = await call(`/api/communities/${communityId}`, { cookie: bobCookie })
    expect(view.status === 200 && view.json?.access === 'member', `community GET as member → ${view.status}`)
    expect(view.json?.membership?.username === bob, 'membership not visible to the new member')

    const chat = await call(`/api/communities/${communityId}/chat`, { cookie: bobCookie })
    expect(chat.status === 200 && Array.isArray(chat.json?.messages), `group chat GET → ${chat.status}`)
    const feed = await call(`/api/communities/${communityId}/content/feed`, { cookie: bobCookie })
    expect(feed.status === 200 && Array.isArray(feed.json?.items), `feed GET → ${feed.status}`)
    return 'joined; membership visible; chat and feed readable'
  })

  await runCheck(3, 'anonymous post hides its author from other members', async () => {
    const post = await call(`/api/communities/${communityId}/content/feed`, {
      method: 'POST',
      cookie: bobCookie,
      body: { body: '匿名验收帖', anonymous: true },
    })
    expect(post.status === 201, `anonymous post → ${post.status} (${post.json?.error ?? ''})`)
    postId = post.json?.item?.id
    expect(typeof postId === 'string', 'no post id in response')

    const own = await call(`/api/communities/${communityId}/content/feed`, { cookie: bobCookie })
    const ownItem = own.json?.items?.find((item) => item.id === postId)
    expect(ownItem?.authorUsername === bob && ownItem?.mine === true, 'the author cannot see their own authorship')

    const ownerView = await call(`/api/communities/${communityId}/content/feed`, { cookie: aliceCookie })
    const ownerItem = ownerView.json?.items?.find((item) => item.id === postId)
    expect(ownerItem?.authorUsername === null, `owner sees authorUsername ${JSON.stringify(ownerItem?.authorUsername)}`)
    expect(ownerItem?.anonymous === true && ownerItem?.mine === false, 'post not flagged anonymous to the owner')
    expect(!ownerView.text.includes(bob), 'owner feed response leaks the author username somewhere')
    return 'owner view: authorUsername null, username absent from the whole payload'
  })

  await runCheck(4, 'DM survives leaving the community', async () => {
    const dm1 = await call('/api/dm', {
      method: 'POST',
      cookie: bobCookie,
      body: { to: alice, body: '验收私聊一', originCommunityId: communityId },
    })
    expect(dm1.status === 201, `DM while both are members → ${dm1.status} (${dm1.json?.error ?? ''})`)

    const left = await call(`/api/communities/${communityId}/leave`, { method: 'POST', cookie: bobCookie, body: {} })
    expect(left.status === 200, `leave → ${left.status}`)
    const gone = await call(`/api/communities/${communityId}`, { cookie: bobCookie })
    expect(gone.status === 404, `community GET after leaving → ${gone.status} (expected 404)`)

    const dm2 = await call('/api/dm', {
      method: 'POST',
      cookie: bobCookie,
      body: { to: alice, body: '验收私聊二，已退出社区' },
    })
    expect(dm2.status === 201, `DM after leaving → ${dm2.status} (${dm2.json?.error ?? ''})`)

    const threads = await call('/api/dm', { cookie: aliceCookie })
    const thread = threads.json?.threads?.find(
      (entry) => (entry.a === alice && entry.b === bob) || (entry.a === bob && entry.b === alice),
    )
    expect(!!thread, 'A does not see the DM thread')
    const messages = await call(`/api/dm/${thread?.id}`, { cookie: aliceCookie })
    const fromBob = messages.json?.messages?.filter((entry) => entry.from === bob) ?? []
    expect(
      messages.status === 200 && fromBob.length >= 2,
      `A reads the thread → ${messages.status}, messages from B: ${fromBob.length}`,
    )
    return 'relation persisted; both DMs delivered and readable by A after B left'
  })

  await runCheck(5, 'disabling the feed plugin 404s its API; re-enabling restores the data', async () => {
    const disable = await call(`/api/communities/${communityId}/plugins`, {
      method: 'PATCH',
      cookie: aliceCookie,
      body: { pluginId: 'feed', enabled: false },
    })
    expect(disable.status === 200, `disable feed → ${disable.status} (${disable.json?.error ?? ''})`)

    const gone = await call(`/api/communities/${communityId}/content/feed`, { cookie: aliceCookie })
    expect(gone.status === 404, `feed GET while disabled → ${gone.status} (expected 404)`)

    const enable = await call(`/api/communities/${communityId}/plugins`, {
      method: 'PATCH',
      cookie: aliceCookie,
      body: { pluginId: 'feed', enabled: true },
    })
    expect(enable.status === 200, `re-enable feed → ${enable.status}`)

    const back = await call(`/api/communities/${communityId}/content/feed`, { cookie: aliceCookie })
    const restored = back.json?.items?.find((item) => item.id === postId)
    expect(back.status === 200 && !!restored, `feed GET after re-enable → ${back.status}, post restored: ${!!restored}`)
    return 'disabled → 404; re-enabled → the anonymous post is still there'
  })

  await runCheck(6, 'non-member sees the private community as non-existent', async () => {
    const eveReg = await register(eve)
    expect(eveReg.status === 201, `register ${eve} → ${eveReg.status}`)
    const eveCookie = eveReg.cookie

    const view = await call(`/api/communities/${communityId}`, { cookie: eveCookie })
    expect(view.status === 404, `community GET as non-member → ${view.status} (expected 404)`)
    const feed = await call(`/api/communities/${communityId}/content/feed`, { cookie: eveCookie })
    expect(feed.status === 404, `content GET as non-member → ${feed.status} (expected 404)`)
    return 'both community GET and content GET return 404'
  })

  await runCheck(7, 'site admin unmasks an anonymous author, audited; non-site-admins rejected', async () => {
    // A non-site-admin (B is a plain user) must be rejected before anything is revealed.
    const asBob = await call('/api/admin/unmask', {
      method: 'POST',
      cookie: bobCookie,
      body: { communityId, pluginId: 'feed', contentId: postId, reason: 'acceptance' },
    })
    expect(asBob.status === 403, `unmask as plain user → ${asBob.status} (expected 403)`)

    // Promote A to site admin by writing users.json directly (documented), then re-login.
    await makeSiteAdmin(alice)
    const relogin = await call('/api/auth/login', { method: 'POST', body: { username: alice, password: PASSWORD } })
    expect(relogin.status === 200, `re-login after promotion → ${relogin.status}`)
    aliceCookie = cookieOf(relogin.res) ?? aliceCookie

    const unmask = await call('/api/admin/unmask', {
      method: 'POST',
      cookie: aliceCookie,
      body: { communityId, pluginId: 'feed', contentId: postId, reason: 'acceptance' },
    })
    expect(unmask.status === 200, `unmask as site admin → ${unmask.status} (${unmask.json?.error ?? ''})`)
    expect(unmask.json?.authorUsername === bob, `unmasked author is ${JSON.stringify(unmask.json?.authorUsername)} (expected ${bob})`)

    const entries = (await siteAuditEntries()).filter(
      (entry) => entry.action === 'content.unmask' && entry.scope === 'site' && entry.targetId === postId,
    )
    expect(entries.length >= 1 && entries[0].actor === alice, 'no site-audit content.unmask entry recorded')
    return `unmasked → ${bob}; site audit entry recorded (community-admin rejection is covered by unit tests: tests/routes.test.ts)`
  })

  console.log('SKIP (manual)  8. theme switch changes tokens')
  console.log('      1) Open two communities whose theme.primary values differ.')
  console.log('      2) Switch between them with the top switcher.')
  console.log('      3) The top bar, background and buttons follow each community’s color;')
  console.log('         switching to 消息 (personal) restores the personal theme.')

  const failed = results.filter((entry) => !entry.ok)
  const passed = results.length - failed.length
  console.log('')
  console.log(
    `${passed}/8 checks passed, 1 skipped (manual)${failed.length ? ` — ${failed.length} FAILED` : ''}`,
  )
  if (failed.length > 0) process.exit(1)
}

try {
  if (!(await serverReachable())) {
    console.log(`FAIL  server unreachable at ${BASE} — start it first (npm run dev, or npm run build && npm start)`)
    console.log('\n0/8 checks passed')
    process.exit(1)
  }
  console.log(`HiComu M1 acceptance — ${BASE}  (data: ${DATA_DIR})\n`)
  await run()
} catch (error) {
  console.error(`FAIL  acceptance crashed — ${error?.stack ?? error}`)
  process.exit(1)
}

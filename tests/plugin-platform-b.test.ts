import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createUser, findUser } from '../lib/users'
import { addMember, createCommunity, createHome, ensureExploreSpace } from '../lib/communities'
import { addFriend } from '../lib/dm'
import { signSession } from '../lib/auth'
import { saveAuthorPlugin } from '../lib/community-plugins'
import { installPlugin } from '../lib/plugins/host'
import { createContent } from '../lib/content'
import { officialPlugins } from '../lib/plugins/registry'
import { loadResolvedPersonalShell } from '../lib/personal-plugins'
import { POST as actionGateRoute } from '../app/api/plugins/action-gate/route'
import { POST as communityCallRoute } from '../app/api/communities/[id]/plugins/[pluginId]/call/route'
import { POST as personalMountRoute } from '../app/api/me/personal-plugins/route'
import { POST as personalCallRoute } from '../app/api/me/personal-plugins/[pluginId]/call/route'
import { POST as homeCallRoute } from '../app/api/homes/[id]/plugins/[pluginId]/call/route'
import { POST as exploreCallRoute } from '../app/api/explore/plugins/[pluginId]/call/route'
import { POST as roomPostRoute } from '../app/api/plugins/room/route'
import { loadPluginLibSources } from '../lib/plugin-libs'
import { getRoomSnapshot } from '../lib/plugin-room'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-plugin-b-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

function cookieFor(username: string): string {
  return `hicomu_session=${encodeURIComponent(signSession(username))}`
}

function send(url: string, method: string, body: unknown, cookie: string): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

describe('Phase B: Kernel data access, Action Gate, Personal scope, Shell & Scene slots', () => {
  it('enforces blog.read, qa.read, chat.read, friends.read and Action Gate for chat.send / dm.send', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'B1 Test', slug: 'b1-test' })
    await addMember(community.id, 'bob')
    await addMember(community.id, 'carol')
    await addFriend('alice', 'bob')
    await addFriend('alice', 'carol')

    const aliceUser = (await findUser('alice'))!
    await createContent({
      community,
      plugin: officialPlugins.blog,
      author: aliceUser,
      title: '公开笔记',
      body: '大家都能看',
      media: [],
      anonymous: false,
      visibility: 'members',
    })
    await createContent({
      community,
      plugin: officialPlugins.blog,
      author: aliceUser,
      title: '私密草稿',
      body: '仅自己可见',
      media: [],
      anonymous: false,
      visibility: 'author',
    })
    await createContent({
      community,
      plugin: officialPlugins.qa,
      author: aliceUser,
      title: '如何写插件？',
      body: '请教一下',
      media: [],
      anonymous: false,
      visibility: 'members',
    })

    const saved = await saveAuthorPlugin({
      actor: 'alice',
      spaceId: community.id,
      publishTier: 'space',
      name: '全能助手',
      description: '读取博客问答与群发',
      permissions: ['blog.read', 'qa.read', 'chat.read', 'friends.read', 'chat.send', 'dm.send'],
      surfaceKinds: ['home-widget'],
      code: '<div>helper</div>',
    })
    await installPlugin(community.id, saved.pluginId)

    // Bob reads blog -> sees member post, NEVER sees Alice's author-only draft.
    const blogRes = await communityCallRoute(
      send(`/api/communities/${community.id}/plugins/${saved.pluginId}/call`, 'POST', { method: 'blog.list' }, cookieFor('bob')),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(blogRes.status).toBe(200)
    const blogJson = (await blogRes.json()) as { result: { items: Array<{ title?: string }> } }
    expect(blogJson.result.items.map((i) => i.title)).toEqual(['公开笔记'])

    // Bob reads qa -> sees question.
    const qaRes = await communityCallRoute(
      send(`/api/communities/${community.id}/plugins/${saved.pluginId}/call`, 'POST', { method: 'qa.list' }, cookieFor('bob')),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(qaRes.status).toBe(200)
    const qaJson = (await qaRes.json()) as { result: { items: Array<{ title?: string }> } }
    expect(qaJson.result.items.map((i) => i.title)).toEqual(['如何写插件？'])

    // Alice reads friends -> sees bob & carol.
    const friendsRes = await communityCallRoute(
      send(`/api/communities/${community.id}/plugins/${saved.pluginId}/call`, 'POST', { method: 'friends.list' }, cookieFor('alice')),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(friendsRes.status).toBe(200)
    const friendsJson = (await friendsRes.json()) as { result: { friends: Array<{ username: string }> } }
    expect(friendsJson.result.friends.map((f) => f.username).sort()).toEqual(['bob', 'carol'])

    // Direct chat.send WITHOUT Action Gate token MUST be rejected!
    const forgedChat = await communityCallRoute(
      send(
        `/api/communities/${community.id}/plugins/${saved.pluginId}/call`,
        'POST',
        { method: 'chat.send', params: { body: '静默发送测试' } },
        cookieFor('alice'),
      ),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(forgedChat.status).toBe(403)

    // Mint Action Gate token as Alice for chat.send with a structured card.
    const gateRes = await actionGateRoute(
      send(
        '/api/plugins/action-gate',
        'POST',
        {
          spaceId: community.id,
          pluginId: saved.pluginId,
          method: 'chat.send',
          params: { body: '投票开始啦' },
        },
        cookieFor('alice'),
      ),
    )
    expect(gateRes.status).toBe(200)
    const { token } = (await gateRes.json()) as { token: string }

    // Tampering with body using the same token MUST fail!
    const tamperedChat = await communityCallRoute(
      send(
        `/api/communities/${community.id}/plugins/${saved.pluginId}/call`,
        'POST',
        { method: 'chat.send', params: { body: '被篡改的内容', _actionToken: token } },
        cookieFor('alice'),
      ),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(tamperedChat.status).toBe(403)

    // Exact confirmed payload succeeds with chat-card!
    const okChat = await communityCallRoute(
      send(
        `/api/communities/${community.id}/plugins/${saved.pluginId}/call`,
        'POST',
        {
          method: 'chat.send',
          params: {
            body: '投票开始啦',
            card: { title: '周末聚会投票', summary: '周六 vs 周日' },
            _actionToken: token,
          },
        },
        cookieFor('alice'),
      ),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(okChat.status).toBe(200)

    // Replaying the same single-use token MUST fail!
    const replayChat = await communityCallRoute(
      send(
        `/api/communities/${community.id}/plugins/${saved.pluginId}/call`,
        'POST',
        { method: 'chat.send', params: { body: '投票开始啦', _actionToken: token } },
        cookieFor('alice'),
      ),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(replayChat.status).toBe(403)

    // chat.list sees the confirmed card message.
    const chatListRes = await communityCallRoute(
      send(`/api/communities/${community.id}/plugins/${saved.pluginId}/call`, 'POST', { method: 'chat.list' }, cookieFor('bob')),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(chatListRes.status).toBe(200)
    const chatListJson = (await chatListRes.json()) as { result: { messages: Array<{ body: string }> } }
    expect(chatListJson.result.messages.some((m) => m.body === '投票开始啦')).toBe(true)

    // Batch dm.send via Action Gate to bob & carol.
    const dmGateRes = await actionGateRoute(
      send(
        '/api/plugins/action-gate',
        'POST',
        {
          spaceId: community.id,
          pluginId: saved.pluginId,
          method: 'dm.send',
          params: { to: ['bob', 'carol'], body: '新年快乐！' },
        },
        cookieFor('alice'),
      ),
    )
    expect(dmGateRes.status).toBe(200)
    const dmGate = (await dmGateRes.json()) as { token: string }

    const dmSendRes = await communityCallRoute(
      send(
        `/api/communities/${community.id}/plugins/${saved.pluginId}/call`,
        'POST',
        { method: 'dm.send', params: { to: ['bob', 'carol'], body: '新年快乐！', _actionToken: dmGate.token } },
        cookieFor('alice'),
      ),
      { params: Promise.resolve({ id: community.id, pluginId: saved.pluginId }) },
    )
    expect(dmSendRes.status).toBe(200)
    const dmJson = (await dmSendRes.json()) as { result: { sent: Array<{ to: string }> } }
    expect(dmJson.result.sent.map((s) => s.to).sort()).toEqual(['bob', 'carol'])
  })

  it('supports personal global shell-tab / shell-dock mounting and per-user isolated KV storage', async () => {
    const home = await createHome({ owner: 'alice', name: 'Alice Home' })
    const saved = await saveAuthorPlugin({
      actor: 'alice',
      spaceId: home.id,
      publishTier: 'space',
      name: '个人备忘录',
      description: '跨页常驻',
      surfaceKinds: ['home-widget'],
      code: '<div>notes</div>',
    })

    const mountDock = await personalMountRoute(
      send('/api/me/personal-plugins', 'POST', { kind: 'dock', pluginId: saved.pluginId, label: '备忘录' }, cookieFor('alice')),
    )
    expect(mountDock.status).toBe(200)

    const mountTab = await personalMountRoute(
      send('/api/me/personal-plugins', 'POST', { kind: 'tab', pluginId: saved.pluginId, label: '我的工具' }, cookieFor('alice')),
    )
    expect(mountTab.status).toBe(200)

    const shell = await loadResolvedPersonalShell('alice')
    expect(shell.docks).toHaveLength(1)
    expect(shell.docks[0].label).toBe('备忘录')
    expect(shell.tabs).toHaveLength(1)
    expect(shell.tabs[0].href).toBe(`/me/p/${saved.pluginId}`)

    // Personal KV store writes under personal:<username> namespace.
    const setRes = await personalCallRoute(
      send(`/api/me/personal-plugins/${saved.pluginId}/call`, 'POST', { method: 'store.set', params: { key: 'k1', value: 'alice-secret' } }, cookieFor('alice')),
      { params: Promise.resolve({ pluginId: saved.pluginId }) },
    )
    expect(setRes.status).toBe(200)

    const getRes = await personalCallRoute(
      send(`/api/me/personal-plugins/${saved.pluginId}/call`, 'POST', { method: 'store.get', params: { key: 'k1' } }, cookieFor('alice')),
      { params: Promise.resolve({ pluginId: saved.pluginId }) },
    )
    expect(getRes.status).toBe(200)
    expect(((await getRes.json()) as { result: string }).result).toBe('alice-secret')

    // Bob cannot mount Alice's space-tier private/origin plugin into his personal shell.
    const bobMount = await personalMountRoute(
      send('/api/me/personal-plugins', 'POST', { kind: 'dock', pluginId: saved.pluginId }, cookieFor('bob')),
    )
    expect(bobMount.status).toBe(404)
  })

  it('allows authorized Home visitors to submit anonymous content and store entries without allowing store.clear', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'Shared', slug: 'shared-home-test' })
    await addMember(community.id, 'bob', 'member')
    await addFriend('alice', 'bob')
    const home = await createHome({ owner: 'alice', name: 'Alice Home', visibility: 'friends' })

    const saved = await saveAuthorPlugin({
      actor: 'alice',
      spaceId: home.id,
      publishTier: 'space',
      name: '匿名提问箱',
      description: '好友匿名留言',
      permissions: ['content.read', 'content.write', 'visitor.write'],
      surfaceKinds: ['home-widget', 'page'],
      code: '<div>box</div>',
    })
    await installPlugin(home.id, saved.pluginId)

    // Bob (friend) can post anonymously via content.create and write via store.set
    const postRes = await homeCallRoute(
      send(
        `/api/homes/${home.id}/plugins/${saved.pluginId}/call`,
        'POST',
        { method: 'content.create', params: { body: '偷偷夸你一句', anonymous: true } },
        cookieFor('bob'),
      ),
      { params: Promise.resolve({ id: home.id, pluginId: saved.pluginId }) },
    )
    expect(postRes.status).toBe(200)

    const listRes = await homeCallRoute(
      send(
        `/api/homes/${home.id}/plugins/${saved.pluginId}/call`,
        'POST',
        { method: 'content.list', params: { limit: 10 } },
        cookieFor('alice'),
      ),
      { params: Promise.resolve({ id: home.id, pluginId: saved.pluginId }) },
    )
    expect(listRes.status).toBe(200)
    const listJson = (await listRes.json()) as {
      result: { items: Array<{ body: string; anonymous?: boolean; author?: string | null }> }
    }
    expect(listJson.result.items).toHaveLength(1)
    expect(listJson.result.items[0].body).toBe('偷偷夸你一句')
    expect(listJson.result.items[0].anonymous).toBe(true)

    // Non-admin visitor can also write to an explore plugin if it declares `visitor.write`.
    await createAdminUser({
      username: 'siteadmin',
      password: 'password123',
      displayName: 'SiteAdmin',
      avatarColor: '#10b981',
    })
    const explore = await ensureExploreSpace()
    const exploreGuestbook = await saveAuthorPlugin({
      actor: 'siteadmin',
      spaceId: explore.id,
      publishTier: 'space',
      name: '浏览页留言板',
      description: '访客留言',
      permissions: ['content.read', 'content.write', 'visitor.write'],
      surfaceKinds: ['home-widget'],
      code: '<div>guestbook</div>',
    })
    await installPlugin(explore.id, exploreGuestbook.pluginId)

    const exploreWriteRes = await exploreCallRoute(
      send(
        `/api/explore/plugins/${exploreGuestbook.pluginId}/call`,
        'POST',
        { method: 'content.create', params: { body: '浏览页打卡！' } },
        cookieFor('bob'),
      ),
      { params: Promise.resolve({ pluginId: exploreGuestbook.pluginId }) },
    )
    expect(exploreWriteRes.status).toBe(200)

    const exploreStoreRes = await exploreCallRoute(
      send(
        `/api/explore/plugins/${exploreGuestbook.pluginId}/call`,
        'POST',
        { method: 'store.set', params: { key: 'msg-bob', value: 'hello' } },
        cookieFor('bob'),
      ),
      { params: Promise.resolve({ pluginId: exploreGuestbook.pluginId }) },
    )
    expect(exploreStoreRes.status).toBe(200)
    expect(listJson.result.items[0].author ?? null).toBeNull()

    const storeSetRes = await homeCallRoute(
      send(
        `/api/homes/${home.id}/plugins/${saved.pluginId}/call`,
        'POST',
        { method: 'store.set', params: { key: 'guestbook', value: '["hi"]' } },
        cookieFor('bob'),
      ),
      { params: Promise.resolve({ id: home.id, pluginId: saved.pluginId }) },
    )
    expect(storeSetRes.status).toBe(200)

    // Bob still cannot wipe Alice's entire plugin store
    const clearRes = await homeCallRoute(
      send(
        `/api/homes/${home.id}/plugins/${saved.pluginId}/call`,
        'POST',
        { method: 'store.clear', params: {} },
        cookieFor('bob'),
      ),
      { params: Promise.resolve({ id: home.id, pluginId: saved.pluginId }) },
    )
    expect(clearRes.status).toBe(403)
  })

  it('supports isolated per-user room presence, ephemeral events, and all 5 bundled local libs', async () => {
    const community = await createCommunity({ owner: 'alice', name: 'RPG Room', slug: 'rpg-room-test' })
    await addMember(community.id, 'bob', 'member')

    const p1 = await roomPostRoute(
      send(
        '/api/plugins/room',
        'POST',
        { spaceId: community.id, pluginId: 'cp-testrpg12345', action: 'presence', state: { x: 10, y: 20 } },
        cookieFor('alice'),
      ),
    )
    expect(p1.status).toBe(200)

    const p2 = await roomPostRoute(
      send(
        '/api/plugins/room',
        'POST',
        { spaceId: community.id, pluginId: 'cp-testrpg12345', action: 'presence', state: { x: 80, y: 50 } },
        cookieFor('bob'),
      ),
    )
    expect(p2.status).toBe(200)

    const snap = getRoomSnapshot(community.id, 'cp-testrpg12345')
    expect(snap).toHaveLength(2)
    expect(snap.find((s) => s.username === 'alice')?.state).toEqual({ x: 10, y: 20 })
    expect(snap.find((s) => s.username === 'bob')?.state).toEqual({ x: 80, y: 50 })

    const evRes = await roomPostRoute(
      send(
        '/api/plugins/room',
        'POST',
        { spaceId: community.id, pluginId: 'cp-testrpg12345', action: 'emit', eventType: 'danmaku', payload: { text: 'hello' } },
        cookieFor('bob'),
      ),
    )
    expect(evRes.status).toBe(200)

    const libs = await loadPluginLibSources(['three', 'chart', 'marked', 'matter', 'confetti'])
    expect(libs).toHaveLength(5)
  })
})

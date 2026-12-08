import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUser } from '../lib/users'
import { addMember, createCommunity, createHome } from '../lib/communities'
import { AI_PROVIDER_PRESETS, findAiPreset } from '../lib/ai-presets'
import { parseAiPluginResponse } from '../lib/ai-plugin-gen'
import { applySpaceAgentPlan, parseSpaceAgentPlan } from '../lib/ai-space-agent'
import { authenticatePatToken, createPat, listPats, revokePat } from '../lib/pat'
import { loadCommunityManifest } from '../lib/plugins/host'
import { GET as authoringSdkRoute } from '../app/api/authoring/sdk/route'
import { GET as authoringSpacesRoute } from '../app/api/authoring/spaces/route'
import {
  GET as authoringListPluginsRoute,
  POST as authoringSavePluginRoute,
} from '../app/api/authoring/plugins/route'
import { GET as authoringGetPluginRoute } from '../app/api/authoring/plugins/[pluginId]/route'
import { POST as authoringDeployRoute } from '../app/api/authoring/spaces/[spaceId]/deploy/route'
import { POST as authoringRollbackRoute } from '../app/api/authoring/plugins/[pluginId]/rollback/route'
import { POST as remoteMcpRoute } from '../app/api/mcp/route'
import { p } from '../lib/paths'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hicomu-plugin-a5-'))
  process.env.HICOMU_DATA_DIR = dir
  await createUser({ username: 'alice', password: 'password123', displayName: 'Alice', avatarColor: '#3b82f6' })
  await createUser({ username: 'bob', password: 'password123', displayName: 'Bob', avatarColor: '#22c55e' })
  await createUser({ username: 'carol', password: 'password123', displayName: 'Carol', avatarColor: '#f59e0b' })
})

afterEach(async () => {
  delete process.env.HICOMU_DATA_DIR
  await rm(dir, { recursive: true, force: true })
})

function bearerReq(url: string, token: string, method = 'GET', body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

describe('Phase A2–A5: AI presets, PAT auth, Authoring API & MCP Server', () => {
  it('provides closed-source and open-source/local AI presets and parses structured AI output', () => {
    expect(AI_PROVIDER_PRESETS.some((p) => p.category === 'closed-global')).toBe(true)
    expect(AI_PROVIDER_PRESETS.some((p) => p.category === 'closed-cn')).toBe(true)
    expect(AI_PROVIDER_PRESETS.some((p) => p.category === 'open-local')).toBe(true)
    expect(findAiPreset('ollama')?.requiresKey).toBe(false)
    expect(findAiPreset('anthropic')?.protocol).toBe('anthropic')

    const parsed = parseAiPluginResponse(
      '```json\n' +
        JSON.stringify({
          summary: '做了一个星空背景',
          name: '星空',
          description: 'Three.js 星空',
          icon: 'star',
          surfaceKinds: ['space-backdrop'],
          libs: ['three'],
          embedDomains: ['music.163.com'],
          permissions: ['content.read', 'members.admit'],
          configSchema: {
            type: 'object',
            properties: {
              count: { type: 'number', label: '数量', default: 300 },
            },
          },
          code: '<!doctype html><html><body><canvas></canvas></body></html>',
        }) +
        '\n```',
      {},
    )
    expect(parsed.draft.name).toBe('星空')
    expect(parsed.draft.libs).toEqual(['three'])
    expect(parsed.draft.embedDomains).toEqual(['music.163.com'])
    // Disallowed permission (`members.admit`) is stripped cleanly.
    expect(parsed.draft.permissions).toEqual(['content.read'])
    expect(parsed.draft.surfaceKinds).toEqual(['space-backdrop'])

    // Fallback when model returns raw HTML fence
    const htmlOnly = parseAiPluginResponse('```html\n<div>hi</div>\n```', {
      targetSurface: 'home-widget',
    })
    expect(htmlOnly.draft.code).toBe('<div>hi</div>')
  })

  it('mints hashed PATs, authenticates, lists, and revokes cleanly', async () => {
    const minted = await createPat({ username: 'alice', name: 'Antigravity' })
    expect(minted.token.startsWith('hicomu_pat_')).toBe(true)

    // Raw token must never appear on disk.
    const rawDisk = await readFile(p.pats(), 'utf8')
    expect(rawDisk).not.toContain(minted.token)

    const authed = await authenticatePatToken(minted.token)
    expect(authed?.username).toBe('alice')
    expect(await listPats('alice')).toHaveLength(1)

    expect(await revokePat('bob', minted.record.id)).toBe(false)
    expect(await revokePat('alice', minted.record.id)).toBe(true)
    expect(await authenticatePatToken(minted.token)).toBeNull()
  })

  it('authorizes PAT requests across SDK, spaces, upsert, deploy (widget/backdrop/overlay), and rollback', async () => {
    const home = await createHome({ owner: 'alice', name: 'Alice Home' })
    const comm = await createCommunity({ owner: 'alice', name: '共建社区', slug: 'coop-comm' })
    await addMember(comm.id, 'bob', 'builder')
    await addMember(comm.id, 'carol', 'member')

    const alicePat = (await createPat({ username: 'alice', name: 'Alice MCP' })).token
    const bobPat = (await createPat({ username: 'bob', name: 'Bob MCP' })).token
    const carolPat = (await createPat({ username: 'carol', name: 'Carol MCP' })).token

    // SDK endpoint
    const sdkRes = await authoringSdkRoute(bearerReq('/api/authoring/sdk', alicePat))
    expect(sdkRes.status).toBe(200)
    const sdkJson = (await sdkRes.json()) as { sdkGuide: string; surfaces: string[] }
    expect(sdkJson.sdkGuide).toContain('window.hic')
    expect(sdkJson.surfaces).toContain('space-backdrop')

    // Spaces endpoint: bob sees his own home + coop-comm (builder), carol only sees her own home
    const bobSpaces = (await (await authoringSpacesRoute(bearerReq('/api/authoring/spaces', bobPat))).json()) as {
      spaces: Array<{ id: string; kind: string }>
    }
    expect(bobSpaces.spaces.some((s) => s.id === comm.id)).toBe(true)

    const carolSpaces = (await (await authoringSpacesRoute(bearerReq('/api/authoring/spaces', carolPat))).json()) as {
      spaces: Array<{ id: string; kind: string }>
    }
    expect(carolSpaces.spaces.some((s) => s.id === comm.id)).toBe(false)

    // Carol (plain member) cannot save plugin into coop-comm or alice's home
    const deniedSave = await authoringSavePluginRoute(
      bearerReq('/api/authoring/plugins', carolPat, 'POST', {
        spaceId: comm.id,
        name: '越权',
        description: 'x',
        code: '<div>x</div>',
      }),
    )
    expect(deniedSave.status).toBe(403)

    // Alice creates a plugin for her Home via PAT, deploys as widget + backdrop + overlay, then rolls back
    const createdRes = await authoringSavePluginRoute(
      bearerReq('/api/authoring/plugins', alicePat, 'POST', {
        spaceId: home.id,
        name: '星空与彩蛋',
        description: 'Three.js + 马里奥',
        icon: 'game',
        libs: ['three'],
        embedDomains: ['music.163.com'],
        surfaceKinds: ['home-widget', 'space-backdrop', 'space-overlay'],
        configSchema: {
          type: 'object',
          properties: { stars: { type: 'number', label: '星星', default: 200 } },
        },
        code: '<div>v1-good</div>',
      }),
    )
    expect(createdRes.status).toBe(200)
    const created = (await createdRes.json()) as { pluginId: string; version: string }

    const listRes = await authoringListPluginsRoute(
      bearerReq(`/api/authoring/plugins?spaceId=${home.id}`, alicePat),
    )
    expect(listRes.status).toBe(200)
    const listData = (await listRes.json()) as { plugins: Array<{ id: string }> }
    expect(listData.plugins.map((x) => x.id)).toContain(created.pluginId)

    // Deploy to home-widget, space-backdrop, and space-overlay
    for (const payload of [
      { pluginId: created.pluginId, surface: 'home-widget', config: { stars: 400 } },
      { pluginId: created.pluginId, surface: 'space-backdrop', interactive: true },
      { pluginId: created.pluginId, surface: 'space-overlay', trigger: 'hotkey', hotkey: 'konami', label: '马里奥' },
    ]) {
      const deployRes = await authoringDeployRoute(
        bearerReq(`/api/authoring/spaces/${home.id}/deploy`, alicePat, 'POST', payload),
        { params: Promise.resolve({ spaceId: home.id }) },
      )
      expect(deployRes.status).toBe(200)
    }

    const homeManifest = await loadCommunityManifest(home.id)
    expect(homeManifest.portal?.modules.some((m) => m.pluginId === created.pluginId && m.mode === 'widget')).toBe(true)
    expect(homeManifest.portal?.backdrop?.pluginId).toBe(created.pluginId)
    expect(homeManifest.portal?.overlays?.[0].hotkey).toBe('konami')

    // Update to v2 then rollback to v1
    await authoringSavePluginRoute(
      bearerReq('/api/authoring/plugins', alicePat, 'POST', {
        spaceId: home.id,
        pluginId: created.pluginId,
        name: '星空与彩蛋',
        description: 'Three.js + 马里奥',
        code: '<div>v2-bad</div>',
      }),
    )

    const rbRes = await authoringRollbackRoute(
      bearerReq(`/api/authoring/plugins/${created.pluginId}/rollback`, alicePat, 'POST', {
        targetVersion: created.version,
      }),
      { params: Promise.resolve({ pluginId: created.pluginId }) },
    )
    expect(rbRes.status).toBe(200)

    const getRes = await authoringGetPluginRoute(
      bearerReq(`/api/authoring/plugins/${created.pluginId}`, alicePat),
      { params: Promise.resolve({ pluginId: created.pluginId }) },
    )
    expect(getRes.status).toBe(200)
    const getData = (await getRes.json()) as { plugin: { code: string } }
    expect(getData.plugin.code).toBe('<div>v1-good</div>')
  })

  it('starts the zero-dependency MCP server and responds to initialize + tools/list + resources/list', async () => {
    const child = spawn(process.execPath, [path.join(process.cwd(), 'scripts/mcp-server.mjs')], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    const responses: Array<Record<string, unknown>> = []
    let buffer = ''
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8')
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line.trim()) responses.push(JSON.parse(line) as Record<string, unknown>)
      }
    })

    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }) + '\n',
    )
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n')
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'resources/list' }) + '\n')
    child.stdin.end()

    await new Promise<void>((resolve) => {
      child.on('close', () => resolve())
    })

    expect(responses).toHaveLength(3)
    const init = responses.find((r) => r.id === 1)?.result as { serverInfo?: { name?: string } }
    expect(init?.serverInfo?.name).toBe('hicomu-plugin-mcp')

    const toolsRes = responses.find((r) => r.id === 2)?.result as { tools?: Array<{ name: string }> }
    const toolNames = (toolsRes?.tools ?? []).map((t) => t.name)
    expect(toolNames).toContain('hicomu_get_sdk_guide')
    expect(toolNames).toContain('hicomu_upsert_plugin')
    expect(toolNames).toContain('hicomu_deploy_plugin')
    expect(toolNames).toContain('hicomu_rollback_plugin')

    const resourcesRes = responses.find((r) => r.id === 3)?.result as { resources?: Array<{ uri: string }> }
    expect((resourcesRes?.resources ?? []).map((r) => r.uri)).toContain('hicomu://sdk/reference')
  })

  it('parses and applies multi-action Space AI Agent plans (skin + widget + backdrop + overlay)', async () => {
    const home = await createHome({ owner: 'alice', name: 'Alice Live Canvas' })
    const rawPlan = JSON.stringify({
      summary: '已换成深蓝毛玻璃皮肤并添加番茄钟与马里奥彩蛋',
      actions: [
        {
          type: 'update_skin',
          skin: { bgGradient: 'linear-gradient(135deg, #0f172a, #1e1b4b)', surfaceOpacity: 0.8, blurPx: 12 },
        },
        {
          type: 'upsert_widget',
          name: '番茄钟',
          hideTitle: true,
          configSchema: { type: 'object', properties: { minutes: { type: 'number', label: '分钟', default: 25 } } },
          code: '<!doctype html><html><body><div>25:00</div></body></html>',
        },
        {
          type: 'upsert_overlay',
          name: '马里奥',
          trigger: 'hotkey',
          hotkey: 'konami',
          label: '马里奥',
          code: '<!doctype html><html><body><canvas></canvas></body></html>',
        },
      ],
    })

    const plan = parseSpaceAgentPlan(rawPlan)
    expect(plan.actions).toHaveLength(3)

    const applied = await applySpaceAgentPlan(
      { space: home, actor: 'alice', portal: { modules: [] } },
      plan,
    )
    expect(applied.portal.skin?.blurPx).toBe(12)
    expect(applied.portal.modules.some((m) => m.mode === 'widget')).toBe(true)
    expect(applied.portal.overlays?.[0].hotkey).toBe('konami')
    expect(Object.keys(applied.runtimes)).toHaveLength(2)

    // Cross-space AI edit: referencing a plugin from another space (e.g. installed from public
    // library) must NOT throw `wrong_space`; it transparently creates a space-local customized copy.
    const community = await createCommunity({ owner: 'alice', name: 'AI Target', slug: 'ai-target' })
    const homeWidgetId = applied.portal.modules.find((m) => m.mode === 'widget')!.pluginId
    const crossSpacePlan = parseSpaceAgentPlan(
      JSON.stringify({
        summary: '已为当前社区定制番茄钟配色',
        actions: [
          {
            type: 'upsert_widget',
            pluginId: homeWidgetId,
            name: '社区定制番茄钟',
            code: '<!doctype html><html><body><div>45:00</div></body></html>',
          },
        ],
      }),
    )
    const crossApplied = await applySpaceAgentPlan(
      { space: community, actor: 'alice', portal: { modules: [] } },
      crossSpacePlan,
    )
    const newWidget = crossApplied.portal.modules.find((m) => m.mode === 'widget')
    expect(newWidget).toBeTruthy()
    expect(newWidget!.pluginId).not.toBe(homeWidgetId)
  })

  it('serves remote Streamable HTTP MCP (/api/mcp) with PAT auth, upsert, and patch', async () => {
    const minted = await createPat({ username: 'alice', name: 'Remote MCP' })
    const home = await createHome({ owner: 'alice', name: 'Alice Remote Home' })

    const mcpCall = async (payload: Record<string, unknown>) => {
      const res = await remoteMcpRoute(
        new Request('http://localhost/api/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${minted.token}`,
          },
          body: JSON.stringify(payload),
        }),
      )
      expect(res.status).toBe(200)
      return (await res.json()) as { result: Record<string, unknown> }
    }

    const init = await mcpCall({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
    expect((init.result.serverInfo as { name: string }).name).toBe('hicomu-plugin-mcp')

    const tools = await mcpCall({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    const toolNames = (tools.result.tools as Array<{ name: string }>).map((t) => t.name)
    expect(toolNames).toContain('hicomu_upsert_plugin')
    expect(toolNames).toContain('hicomu_patch_plugin')

    const upsert = await mcpCall({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'hicomu_upsert_plugin',
        arguments: {
          spaceId: home.id,
          name: '远程测试挂件',
          surfaceKinds: ['shell-dock'],
          code: '<div>hello v1</div>',
        },
      },
    })
    const upsertBody = JSON.parse(
      ((upsert.result.content as Array<{ text: string }>)[0]?.text ?? '{}'),
    ) as { pluginId: string }
    expect(upsertBody.pluginId).toMatch(/^cp-/)

    const patch = await mcpCall({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'hicomu_patch_plugin',
        arguments: {
          pluginId: upsertBody.pluginId,
          edits: [{ find: 'hello v1', replace: 'hello v2' }],
        },
      },
    })
    const patchBody = JSON.parse(
      ((patch.result.content as Array<{ text: string }>)[0]?.text ?? '{}'),
    ) as { appliedCount: number }
    expect(patchBody.appliedCount).toBe(1)
  })

  it('allows out-of-scope AI replies with empty actions without mutating the space', async () => {
    const home = await createHome({ owner: 'alice', name: 'Alice Home' })

    const refusalPlan = parseSpaceAgentPlan(
      JSON.stringify({
        summary: '抱歉，我无法帮你点外卖或调用外部支付服务，仅支持站内页面外观与小组件创作。',
        nextSteps: ['做一个今日吃什么转盘', '做一个点餐记录便签'],
        actions: [],
      }),
    )
    expect(refusalPlan.noAction).toBe(true)
    expect(refusalPlan.actions).toEqual([])

    const plainRefusal = parseSpaceAgentPlan('抱歉，我只能在 HiComu 站内修改页面和插件，无法帮你点外卖。')
    expect(plainRefusal.noAction).toBe(true)
    expect(plainRefusal.actions).toEqual([])

    expect(() => parseSpaceAgentPlan(JSON.stringify({ summary: '   ', actions: [] }))).toThrow(
      'ai_empty_actions',
    )

    const applied = await applySpaceAgentPlan(
      { space: home, actor: 'alice', portal: { modules: [] } },
      refusalPlan,
    )
    expect(applied.noAction).toBe(true)
    expect(applied.touchedPluginIds).toEqual([])
    expect(applied.plugins).toEqual([])
    expect(applied.summary).toContain('无法帮你点外卖')
  })
})

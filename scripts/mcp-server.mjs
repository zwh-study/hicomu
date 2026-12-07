#!/usr/bin/env node
/**
 * HiComu Native MCP Server (zero dependencies, Node.js >= 22).
 *
 * Connects external AI clients (Antigravity, Claude Code, Cursor, etc.) directly to a
 * HiComu server so they can read the SDK guide, inspect spaces & plugins, author or
 * iterate single-file HTML plugins, deploy them to homes/communities, and rollback.
 *
 * Environment variables:
 *   HICOMU_BASE_URL  Base URL of the HiComu server (default: http://localhost:3000)
 *   HICOMU_TOKEN     Personal Access Token minted in `/me/settings` (`hicomu_pat_...`)
 */

import readline from 'node:readline'

const BASE_URL = (process.env.HICOMU_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '')
const TOKEN = (process.env.HICOMU_TOKEN || '').trim()

const SERVER_INFO = {
  name: 'hicomu-plugin-mcp',
  version: '0.1.0',
}

const TOOLS = [
  {
    name: 'hicomu_get_sdk_guide',
    description:
      'Fetch the HiComu plugin SDK contract, design tokens (--hc-*), available local libraries (such as Three.js), allowlisted embed domains, and configSchema rules. Always call this before writing a new plugin.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'hicomu_list_spaces',
    description:
      'List all spaces (your personal Home and every Community where you are owner/admin/builder) that you are authorized to author and deploy plugins to.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'hicomu_list_plugins',
    description: 'List custom plugins belonging to a specific spaceId (or your private drafts).',
    inputSchema: {
      type: 'object',
      properties: {
        spaceId: { type: 'string', description: 'Target space ID from hicomu_list_spaces' },
      },
      required: ['spaceId'],
    },
  },
  {
    name: 'hicomu_get_plugin',
    description: 'Fetch a plugin’s full source code, manifest, configSchema, and recent version snapshots.',
    inputSchema: {
      type: 'object',
      properties: {
        pluginId: { type: 'string', description: 'Custom plugin ID (cp-...)' },
        version: { type: 'string', description: 'Optional specific version to read' },
      },
      required: ['pluginId'],
    },
  },
  {
    name: 'hicomu_upsert_plugin',
    description:
      'Create a new plugin or save a new instant version snapshot of an existing plugin for a home or community. No site-admin approval required for space/private plugins.',
    inputSchema: {
      type: 'object',
      properties: {
        spaceId: { type: 'string', description: 'Target home or community space ID' },
        pluginId: { type: 'string', description: 'Optional existing pluginId (cp-...) to update' },
        publishTier: {
          type: 'string',
          enum: ['space', 'private'],
          description: '"space" (default, usable in origin space) or "private" (author-only draft)',
        },
        name: { type: 'string', description: 'Short plugin name (<= 40 chars)' },
        description: { type: 'string', description: 'One-line description (<= 120 chars)' },
        icon: { type: 'string', description: 'Icon key (e.g. star, game, music, puzzle, tool)' },
        surfaceKinds: {
          type: 'array',
          items: {
            type: 'string',
            enum: [
              'home-widget',
              'space-backdrop',
              'space-overlay',
              'page',
              'theme-skin',
              'shell-dock',
              'shell-tab',
              'chat-tool',
              'content-addon',
            ],
          },
          description: 'Where this plugin can be mounted',
        },
        libs: {
          type: 'array',
          items: { type: 'string' },
          description: 'Host-bundled local libraries to inline (e.g. ["three"])',
        },
        embedDomains: {
          type: 'array',
          items: { type: 'string' },
          description: 'Allowlisted iframe domains (e.g. ["music.163.com", "player.bilibili.com"])',
        },
        permissions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Minimal permissions: members.read, content.read, content.write, media.write',
        },
        configSchema: {
          type: 'object',
          description:
            'Schema for zero-code ordinary mode controls ({ type: "object", properties: { ... } })',
        },
        code: { type: 'string', description: 'Complete single-file HTML/CSS/JS plugin document' },
        note: { type: 'string', description: 'Optional snapshot change note' },
      },
      required: ['spaceId', 'name', 'code'],
    },
  },
  {
    name: 'hicomu_deploy_plugin',
    description:
      'Install/upgrade a saved plugin into a space and mount it directly to a surface (home-widget, space-backdrop, space-overlay, or page).',
    inputSchema: {
      type: 'object',
      properties: {
        spaceId: { type: 'string', description: 'Target space ID' },
        pluginId: { type: 'string', description: 'Plugin ID (cp-...)' },
        surface: {
          type: 'string',
          enum: ['home-widget', 'space-backdrop', 'space-overlay', 'page'],
          description: 'Target zone to mount into',
        },
        title: { type: 'string', description: 'Optional display title on the portal' },
        config: { type: 'object', description: 'Optional initial config matching configSchema' },
        interactive: {
          type: 'boolean',
          description: 'For space-backdrop: whether the background receives pointer events',
        },
        trigger: {
          type: 'string',
          enum: ['button', 'hotkey', 'always'],
          description: 'For space-overlay: how the overlay/easter-egg opens',
        },
        hotkey: {
          type: 'string',
          description: 'For space-overlay with trigger="hotkey" (e.g. "konami" or "Alt+M")',
        },
        label: { type: 'string', description: 'Button label for space-overlay' },
      },
      required: ['spaceId', 'pluginId', 'surface'],
    },
  },
  {
    name: 'hicomu_rollback_plugin',
    description: 'Roll back a plugin to a previous version snapshot.',
    inputSchema: {
      type: 'object',
      properties: {
        pluginId: { type: 'string', description: 'Plugin ID (cp-...)' },
        targetVersion: { type: 'string', description: 'Version string to restore (e.g. "0.1.0")' },
      },
      required: ['pluginId', 'targetVersion'],
    },
  },
]

const RESOURCES = [
  {
    uri: 'hicomu://sdk/reference',
    name: 'HiComu Plugin SDK Reference',
    description: 'Complete SDK contract, design tokens, surfaces, libs and configSchema format.',
    mimeType: 'text/markdown',
  },
  {
    uri: 'hicomu://spaces',
    name: 'Authorized HiComu Spaces',
    description: 'List of homes and communities you can author plugins for.',
    mimeType: 'application/json',
  },
]

async function apiRequest(endpoint, options = {}) {
  if (!TOKEN) {
    throw new Error(
      'HICOMU_TOKEN is not set. Mint a Personal Access Token in HiComu (/me/settings) and pass it via env HICOMU_TOKEN.',
    )
  }
  const url = `${BASE_URL}${endpoint}`
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      authorization: `Bearer ${TOKEN}`,
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  })
  const text = await res.text()
  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = { raw: text }
  }
  if (!res.ok) {
    const msg = parsed?.message || parsed?.error || `HTTP ${res.status}`
    throw new Error(`HiComu API error (${res.status}): ${msg}`)
  }
  return parsed
}

async function callTool(name, args = {}) {
  switch (name) {
    case 'hicomu_get_sdk_guide':
      return await apiRequest('/api/authoring/sdk')
    case 'hicomu_list_spaces':
      return await apiRequest('/api/authoring/spaces')
    case 'hicomu_list_plugins': {
      const spaceId = encodeURIComponent(String(args.spaceId || ''))
      return await apiRequest(`/api/authoring/plugins?spaceId=${spaceId}`)
    }
    case 'hicomu_get_plugin': {
      const pluginId = encodeURIComponent(String(args.pluginId || ''))
      const query = args.version ? `?version=${encodeURIComponent(String(args.version))}` : ''
      return await apiRequest(`/api/authoring/plugins/${pluginId}${query}`)
    }
    case 'hicomu_upsert_plugin':
      return await apiRequest('/api/authoring/plugins', { method: 'POST', body: args })
    case 'hicomu_deploy_plugin': {
      const spaceId = encodeURIComponent(String(args.spaceId || ''))
      return await apiRequest(`/api/authoring/spaces/${spaceId}/deploy`, {
        method: 'POST',
        body: args,
      })
    }
    case 'hicomu_rollback_plugin': {
      const pluginId = encodeURIComponent(String(args.pluginId || ''))
      return await apiRequest(`/api/authoring/plugins/${pluginId}/rollback`, {
        method: 'POST',
        body: { targetVersion: args.targetVersion },
      })
    }
    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`)
}

function sendResult(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result })
}

function sendError(id, code, message) {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } })
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return
  const { id, method, params } = msg
  const isNotification = id === undefined || id === null

  try {
    if (method === 'initialize') {
      const protocolVersion =
        typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05'
      sendResult(id, {
        protocolVersion,
        capabilities: { tools: {}, resources: {} },
        serverInfo: SERVER_INFO,
      })
      return
    }
    if (method === 'notifications/initialized' || method === 'initialized') {
      return
    }
    if (method === 'ping') {
      if (!isNotification) sendResult(id, {})
      return
    }
    if (method === 'tools/list') {
      sendResult(id, { tools: TOOLS })
      return
    }
    if (method === 'tools/call') {
      const toolName = params?.name
      const toolArgs = params?.arguments || {}
      try {
        const data = await callTool(toolName, toolArgs)
        const text =
          toolName === 'hicomu_get_sdk_guide' && typeof data?.sdkGuide === 'string'
            ? `${data.sdkGuide}\n\n---\nAvailable libs & metadata:\n${JSON.stringify(
                {
                  libs: data.libs,
                  defaultEmbedDomains: data.defaultEmbedDomains,
                  surfaces: data.surfaces,
                  permissions: data.permissions,
                },
                null,
                2,
              )}`
            : JSON.stringify(data, null, 2)
        sendResult(id, { content: [{ type: 'text', text }] })
      } catch (err) {
        sendResult(id, {
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
          isError: true,
        })
      }
      return
    }
    if (method === 'resources/list') {
      sendResult(id, { resources: RESOURCES })
      return
    }
    if (method === 'resources/read') {
      const uri = params?.uri
      if (uri === 'hicomu://sdk/reference') {
        const data = await apiRequest('/api/authoring/sdk')
        sendResult(id, {
          contents: [{ uri, mimeType: 'text/markdown', text: String(data.sdkGuide || '') }],
        })
        return
      }
      if (uri === 'hicomu://spaces') {
        const data = await apiRequest('/api/authoring/spaces')
        sendResult(id, {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
        })
        return
      }
      sendError(id, -32602, `Unknown resource URI: ${uri}`)
      return
    }

    if (!isNotification) {
      sendError(id, -32601, `Method not found: ${method}`)
    }
  } catch (err) {
    if (!isNotification) {
      sendError(id, -32603, err instanceof Error ? err.message : 'Internal error')
    }
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  try {
    const parsed = JSON.parse(trimmed)
    void handleMessage(parsed)
  } catch (err) {
    process.stderr.write(`[hicomu-mcp] invalid JSON line: ${String(err)}\n`)
  }
})

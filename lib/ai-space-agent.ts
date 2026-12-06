import { randomUUID } from 'node:crypto'
import {
  COMMUNITY_PLUGIN_ICONS,
  COMMUNITY_PLUGIN_PERMISSIONS,
  defaultConfigFromSchema,
  normalizeEmbedDomains,
  normalizePluginLibs,
  parseConfigSchema,
} from './community-plugin-shared'
import { buildHiComuSdkGuide, type AiChatMessage } from './ai-plugin-gen'
import { findAiPreset, isValidAiBaseUrl, type AiProtocol } from './ai-presets'
import {
  effectivePublishTier,
  getCommunityPluginRecord,
  saveAuthorPlugin,
} from './community-plugins'
import { installPlugin, loadCommunityManifest, loadSpacePluginRuntimes, upgradePlugin } from './plugins/host'
import { loadEditablePortal, savePortalConfig } from './portal'
import { makeModule } from './portal-modules'
import type {
  Permission,
  PortalConfig,
  Space,
  SpaceOverlayConfig,
  SpaceSkinConfig,
} from './types'

/**
 * Streaming Space AI Agent.
 *
 * The user simply types what they want in the minimalist bottom bar of their real space
 * page. This engine streams live progress from the LLM (OpenAI-compatible or Anthropic),
 * parses one or more concrete page mutations (skin, dynamic backdrop, interactive widget,
 * easter-egg overlay, module tweak), persists them atomically, and returns the updated
 * portal + plugin runtimes so the canvas reflects the change immediately.
 */

export interface SpaceAgentConfig {
  providerId?: string
  baseUrl?: string
  model?: string
  apiKey?: string
  useSiteDefault?: boolean
}

export interface SpaceAgentContext {
  space: Space
  actor: string
  portal: PortalConfig
  focusedPlugin?: {
    id: string
    name: string
    code: string
    configSchema: Record<string, unknown>
  } | null
}

export type SpaceAgentAction =
  | {
      type: 'update_skin'
      skin: SpaceSkinConfig | null
    }
  | {
      type: 'upsert_widget'
      pluginId?: string
      name: string
      description?: string
      icon?: string
      title?: string
      hideTitle?: boolean
      position?: 'top' | 'bottom' | number
      libs?: unknown
      embedDomains?: unknown
      permissions?: unknown
      configSchema?: unknown
      config?: Record<string, unknown>
      code: string
    }
  | {
      type: 'set_backdrop'
      pluginId?: string
      enabled?: boolean
      interactive?: boolean
      name: string
      description?: string
      libs?: unknown
      embedDomains?: unknown
      configSchema?: unknown
      config?: Record<string, unknown>
      code: string
    }
  | {
      type: 'clear_backdrop'
    }
  | {
      type: 'upsert_overlay'
      pluginId?: string
      name: string
      description?: string
      trigger?: 'button' | 'hotkey' | 'always'
      hotkey?: string
      label?: string
      libs?: unknown
      embedDomains?: unknown
      configSchema?: unknown
      config?: Record<string, unknown>
      code: string
    }
  | {
      type: 'update_module'
      moduleId: string
      title?: string
      config?: Record<string, unknown>
    }
  | {
      type: 'remove_module'
      moduleId: string
    }

export interface ParsedSpaceAgentPlan {
  summary: string
  actions: SpaceAgentAction[]
}

export function resolveAiConnection(input: SpaceAgentConfig): {
  protocol: AiProtocol
  baseUrl: string
  model: string
  apiKey: string
} {
  if (input.useSiteDefault) {
    const preset = findAiPreset(process.env.HICOMU_AI_PROVIDER?.trim() || 'deepseek')
    const protocol: AiProtocol = preset?.protocol ?? 'openai'
    const baseUrl = (process.env.HICOMU_AI_BASE_URL?.trim() || preset?.baseUrl || '').replace(/\/+$/, '')
    const model = process.env.HICOMU_AI_MODEL?.trim() || preset?.defaultModel || ''
    const apiKey = process.env.HICOMU_AI_API_KEY?.trim() || ''
    if (!baseUrl || !model) throw new Error('site_ai_not_configured')
    return { protocol, baseUrl, model, apiKey }
  }
  const preset = input.providerId ? findAiPreset(input.providerId) : undefined
  const protocol: AiProtocol = preset?.protocol ?? 'openai'
  const baseUrl = (input.baseUrl?.trim() || preset?.baseUrl || '').replace(/\/+$/, '')
  const model = input.model?.trim() || preset?.defaultModel || ''
  const apiKey = input.apiKey?.trim() || ''
  if (!baseUrl || !isValidAiBaseUrl(baseUrl)) throw new Error('invalid_base_url')
  if (!model) throw new Error('invalid_model')
  if (preset?.requiresKey && !apiKey) throw new Error('missing_api_key')
  return { protocol, baseUrl, model, apiKey }
}

function buildSpaceAgentSystemPrompt(ctx: SpaceAgentContext): string {
  const modulesSummary = ctx.portal.modules.map((m, i) => ({
    index: i,
    id: m.id,
    pluginId: m.pluginId,
    mode: m.mode,
    title: m.title ?? '',
  }))

  return `你是 HiComu 的页面实时创作助手。用户正在自己的「${ctx.space.name}」（${ctx.space.kind === 'home' ? '个人家' : '社区'}）真实画布上，通过页面底部输入框直接告诉你想改变什么。

你的职责是**直接把用户的自然语言变成页面变更动作（actions）**，让页面立刻生效，而无需让用户理解底层插件概念。

${buildHiComuSdkGuide()}

## 当前页面实时状态
- 当前皮肤 skin: ${JSON.stringify(ctx.portal.skin ?? null)}
- 当前动态背景 backdrop: ${JSON.stringify(ctx.portal.backdrop ?? null)}
- 当前浮层/彩蛋 overlays: ${JSON.stringify(ctx.portal.overlays ?? [])}
- 当前主页模块列表 modules: ${JSON.stringify(modulesSummary)}
${
  ctx.focusedPlugin
    ? `- 用户当前聚焦/最近编辑的自定义插件：id=${ctx.focusedPlugin.id}, name=${ctx.focusedPlugin.name}
  configSchema: ${JSON.stringify(ctx.focusedPlugin.configSchema)}
  现有源码:
\`\`\`html
${ctx.focusedPlugin.code.slice(0, 24000)}
\`\`\``
    : ''
}

## 返回格式（严格遵守）
只返回一个合法 JSON 对象（可包裹在 \`\`\`json ... \`\`\` 中）：
{
  "summary": "用 1 句自然、简洁的中文告诉用户你对页面做了什么改变",
  "actions": [
    // 可包含 1 个或多个动作，按需选用：

    // 1) 调整页面整体视觉皮肤（支持同时配亮色与暗色渐变以适配用户的亮/暗色设置；传 null 表示还原默认）
    {
      "type": "update_skin",
      "skin": {
        "bgGradient": "linear-gradient(135deg, #fff7ed, #ffedd5, #fecdd3)",
        "bgGradientDark": "linear-gradient(135deg, #1b1312, #281918, #1d141a)",
        "surfaceOpacity": 0.82,
        "blurPx": 14,
        "radius": 18,
        "tone": "auto", // "auto"（跟随用户亮暗自动适配）| "light"（强制亮色）| "dark"（强制深色，如星空夜景）
        "fontFamily": null
      }
    },

    // 2) 在页面上新增或更新一个交互卡片/小部件（如书单、番茄钟、音乐播放器、相册、看板等）
    {
      "type": "upsert_widget",
      "pluginId": "若要修改已有自定义插件请填其 cp-... id，新建则省略",
      "name": "简短名称（<=20字）",
      "description": "一句话说明",
      "icon": "从 ${COMMUNITY_PLUGIN_ICONS.join('|')} 中选一个",
      "title": "模块标题（可选）",
      "hideTitle": true,
      "position": "bottom", // "top" | "bottom" | 数字索引
      "libs": [], // 用 Three.js 填 ["three"]，且脚本内务必检测 window.THREE 不存在时优雅降级 Canvas 2D
      "embedDomains": [], // 若嵌入网易云/B站等 iframe 必须列出域名，如 ["music.163.com"]
      "permissions": [], // 仅按需从 ${COMMUNITY_PLUGIN_PERMISSIONS.join('|')} 中选
      "configSchema": { "type": "object", "properties": { ... } },
      "code": "完整可运行的 <!doctype html>... 单文件代码"
    },

    // 3) 设置或更新全屏动态背景（如 Three.js 星空、Canvas 极光/樱花/雨滴）
    {
      "type": "set_backdrop",
      "pluginId": "更新已有背景插件时填 id，新建省略",
      "enabled": true,
      "interactive": false,
      "name": "背景名称",
      "description": "一句话说明",
      "libs": ["three"],
      "configSchema": { "type": "object", "properties": { ... } },
      "code": "完整 <!doctype html>（html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}）"
    },

    // 4) 清除动态背景
    { "type": "clear_backdrop" },

    // 5) 新增或更新浮层/互动彩蛋（如按键触发马里奥游戏、悬浮音乐台）
    {
      "type": "upsert_overlay",
      "pluginId": "更新已有浮层时填 id，新建省略",
      "name": "彩蛋名称",
      "description": "一句话说明",
      "trigger": "hotkey", // "button" | "hotkey" | "always"
      "hotkey": "konami", // trigger 为 hotkey 时填写，如 "konami" 或 "Alt+M"
      "label": "右下角按钮名",
      "libs": [],
      "embedDomains": [],
      "configSchema": { "type": "object", "properties": { ... } },
      "code": "完整 <!doctype html>（支持 hic.ui.close() 关闭）"
    },

    // 6) 微调页面上已有模块的标题或配置参数
    { "type": "update_module", "moduleId": "目标模块 id", "title": "新标题", "config": { ... } },

    // 7) 删除某个模块
    { "type": "remove_module", "moduleId": "目标模块 id" }
  ]
}

准则：
1. 界面克制优雅，默认使用 \`var(--hc-*)\` 令牌自然融入页面，不要堆砌花哨无关装饰。
2. 任何单文件插件代码必须高质量、零语法错误、无外部 CDN、且响应 \`hic.config.get()\` 和 \`hic.config.onChange\`。
3. 如果用户只要求改外观（如背景色、渐变、毛玻璃、圆角、字体），优先用轻量秒生效的 \`update_skin\`，不要小题大做写 iframe。`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  const candidate = fenced ? fenced[1].trim() : trimmed
  try {
    const parsed = JSON.parse(candidate) as unknown
    if (isRecord(parsed)) return parsed
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1)) as unknown
        if (isRecord(parsed)) return parsed
      } catch {
        return null
      }
    }
  }
  return null
}

export function parseSpaceAgentPlan(rawText: string): ParsedSpaceAgentPlan {
  const obj = extractJsonObject(rawText)
  if (!obj) {
    // Graceful fallback if the model returned a raw HTML document directly
    const htmlMatch = /```html\s*([\s\S]*?)```/i.exec(rawText)
    if (htmlMatch && htmlMatch[1].trim()) {
      return {
        summary: '已为页面生成并添加了自定义模块。',
        actions: [
          {
            type: 'upsert_widget',
            name: '自定义模块',
            description: '由 AI 生成',
            hideTitle: true,
            code: htmlMatch[1].trim(),
          },
        ],
      }
    }
    throw new Error('ai_invalid_output')
  }

  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim().slice(0, 300)
      : '已按你的想法更新页面。'

  const rawActions = Array.isArray(obj.actions) ? obj.actions : []
  const actions: SpaceAgentAction[] = []
  for (const raw of rawActions) {
    if (!isRecord(raw) || typeof raw.type !== 'string') continue
    if (raw.type === 'update_skin') {
      actions.push({
        type: 'update_skin',
        skin: raw.skin === null ? null : isRecord(raw.skin) ? (raw.skin as SpaceSkinConfig) : null,
      })
    } else if (raw.type === 'clear_backdrop') {
      actions.push({ type: 'clear_backdrop' })
    } else if (raw.type === 'remove_module' && typeof raw.moduleId === 'string') {
      actions.push({ type: 'remove_module', moduleId: raw.moduleId })
    } else if (raw.type === 'update_module' && typeof raw.moduleId === 'string') {
      actions.push({
        type: 'update_module',
        moduleId: raw.moduleId,
        ...(typeof raw.title === 'string' ? { title: raw.title } : {}),
        ...(isRecord(raw.config) ? { config: raw.config } : {}),
      })
    } else if (raw.type === 'upsert_widget' && typeof raw.code === 'string' && raw.code.trim()) {
      actions.push({
        type: 'upsert_widget',
        ...(typeof raw.pluginId === 'string' && raw.pluginId ? { pluginId: raw.pluginId } : {}),
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : '自定义模块',
        description:
          typeof raw.description === 'string' && raw.description.trim()
            ? raw.description.trim().slice(0, 120)
            : '自定义页面模块',
        icon: typeof raw.icon === 'string' ? raw.icon : 'puzzle',
        ...(typeof raw.title === 'string' ? { title: raw.title } : {}),
        hideTitle: raw.hideTitle === true,
        position:
          raw.position === 'top' || raw.position === 'bottom' || typeof raw.position === 'number'
            ? raw.position
            : 'bottom',
        libs: raw.libs,
        embedDomains: raw.embedDomains,
        permissions: raw.permissions,
        configSchema: raw.configSchema,
        ...(isRecord(raw.config) ? { config: raw.config } : {}),
        code: raw.code.trim(),
      })
    } else if (raw.type === 'set_backdrop' && typeof raw.code === 'string' && raw.code.trim()) {
      actions.push({
        type: 'set_backdrop',
        ...(typeof raw.pluginId === 'string' && raw.pluginId ? { pluginId: raw.pluginId } : {}),
        enabled: raw.enabled !== false,
        interactive: raw.interactive === true,
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : '动态背景',
        description:
          typeof raw.description === 'string' && raw.description.trim()
            ? raw.description.trim().slice(0, 120)
            : '空间动态背景',
        libs: raw.libs,
        embedDomains: raw.embedDomains,
        configSchema: raw.configSchema,
        ...(isRecord(raw.config) ? { config: raw.config } : {}),
        code: raw.code.trim(),
      })
    } else if (raw.type === 'upsert_overlay' && typeof raw.code === 'string' && raw.code.trim()) {
      actions.push({
        type: 'upsert_overlay',
        ...(typeof raw.pluginId === 'string' && raw.pluginId ? { pluginId: raw.pluginId } : {}),
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : '彩蛋浮层',
        description:
          typeof raw.description === 'string' && raw.description.trim()
            ? raw.description.trim().slice(0, 120)
            : '空间互动彩蛋',
        trigger:
          raw.trigger === 'always' || raw.trigger === 'hotkey' || raw.trigger === 'button'
            ? raw.trigger
            : 'button',
        ...(typeof raw.hotkey === 'string' ? { hotkey: raw.hotkey } : {}),
        ...(typeof raw.label === 'string' ? { label: raw.label } : {}),
        libs: raw.libs,
        embedDomains: raw.embedDomains,
        configSchema: raw.configSchema,
        ...(isRecord(raw.config) ? { config: raw.config } : {}),
        code: raw.code.trim(),
      })
    }
  }

  if (actions.length === 0) throw new Error('ai_empty_actions')
  return { summary, actions }
}

/**
 * Stream raw text tokens from either OpenAI-compatible or Anthropic upstream APIs.
 * Emits frequent progress callbacks so the user gets immediate live feedback.
 */
export async function streamSpaceAgentModel(input: {
  connection: ReturnType<typeof resolveAiConnection>
  ctx: SpaceAgentContext
  messages: AiChatMessage[]
  signal: AbortSignal
  onChunk: (info: { kind: 'reasoning' | 'content'; totalChars: number; delta: string }) => void
}): Promise<string> {
  const { connection, ctx, messages, signal, onChunk } = input
  const systemPrompt = buildSpaceAgentSystemPrompt(ctx)
  const cleanMessages = messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-10)
  if (cleanMessages.length === 0) throw new Error('empty_messages')

  let res: Response
  if (connection.protocol === 'anthropic') {
    res = await fetch(`${connection.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': connection.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: connection.model,
        max_tokens: 8192,
        stream: true,
        system: systemPrompt,
        messages: cleanMessages.map((m) => ({ role: m.role, content: m.content })),
      }),
      signal,
    })
  } else {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (connection.apiKey) headers.authorization = `Bearer ${connection.apiKey}`
    res = await fetch(`${connection.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: connection.model,
        temperature: 0.4,
        stream: true,
        messages: [
          { role: 'system', content: systemPrompt },
          ...cleanMessages.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
      signal,
    })
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`ai_upstream_error:${res.status}:${errText.slice(0, 220)}`)
  }
  if (!res.body) throw new Error('ai_empty_stream')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let sseBuffer = ''
  let fullContent = ''
  let reasoningChars = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    sseBuffer += decoder.decode(value, { stream: true })
    const lines = sseBuffer.split('\n')
    sseBuffer = lines.pop() ?? ''

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line || line.startsWith(':') || !line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      let parsed: Record<string, unknown>
      try {
        parsed = JSON.parse(payload) as Record<string, unknown>
      } catch {
        continue
      }

      if (connection.protocol === 'anthropic') {
        if (parsed.type === 'content_block_delta' && isRecord(parsed.delta)) {
          if (parsed.delta.type === 'text_delta' && typeof parsed.delta.text === 'string') {
            fullContent += parsed.delta.text
            onChunk({ kind: 'content', totalChars: fullContent.length, delta: parsed.delta.text })
          } else if (parsed.delta.type === 'thinking_delta' && typeof parsed.delta.thinking === 'string') {
            reasoningChars += parsed.delta.thinking.length
            onChunk({ kind: 'reasoning', totalChars: reasoningChars, delta: parsed.delta.thinking })
          }
        }
      } else {
        const choices = Array.isArray(parsed.choices) ? parsed.choices : []
        const first = choices[0]
        if (isRecord(first) && isRecord(first.delta)) {
          const rDelta =
            typeof first.delta.reasoning_content === 'string'
              ? first.delta.reasoning_content
              : typeof first.delta.reasoning === 'string'
                ? first.delta.reasoning
                : ''
          if (rDelta) {
            reasoningChars += rDelta.length
            onChunk({ kind: 'reasoning', totalChars: reasoningChars, delta: rDelta })
          }
          if (typeof first.delta.content === 'string' && first.delta.content) {
            fullContent += first.delta.content
            onChunk({ kind: 'content', totalChars: fullContent.length, delta: first.delta.content })
          }
        }
      }
    }
  }

  return fullContent
}

/** Apply parsed actions directly onto the real space manifest & portal, returning live runtimes. */
export async function applySpaceAgentPlan(
  ctx: SpaceAgentContext,
  plan: ParsedSpaceAgentPlan,
): Promise<{
  summary: string
  portal: PortalConfig
  touchedPluginIds: string[]
  runtimes: Record<
    string,
    {
      pluginId: string
      name: string
      code: string
      libSources: string[]
      embedDomains: string[]
    }
  >
  plugins: Array<{
    id: string
    name: string
    description: string
    icon: string
    surfaces: unknown[]
    permissions: Permission[]
    configSchema: Record<string, unknown>
    libs: string[]
    embedDomains: string[]
  }>
}> {
  const portal: PortalConfig = await loadEditablePortal(ctx.space.id, ctx.space.kind)
  const touchedPluginIds: string[] = []
  const updatedPluginManifests: Array<{
    id: string
    name: string
    description: string
    icon: string
    surfaces: unknown[]
    permissions: Permission[]
    configSchema: Record<string, unknown>
    libs: string[]
    embedDomains: string[]
  }> = []

  async function ensureInstalledLatest(pluginId: string) {
    const manifest = await loadCommunityManifest(ctx.space.id)
    if (!manifest.plugins.some((p) => p.id === pluginId)) {
      await installPlugin(ctx.space.id, pluginId)
    } else {
      await upgradePlugin(ctx.space.id, pluginId)
    }
  }

  /**
   * Only update an existing pluginId in-place when it belongs to THIS space and the actor
   * can write to it. If AI is customizing a public plugin installed from another space (or
   * emits a non-existent id), return undefined so `saveAuthorPlugin` seamlessly creates a
   * space-local customized copy and replaces the slot in place — never throwing `wrong_space`.
   */
  async function resolveEditablePluginId(requestedId?: string): Promise<string | undefined> {
    if (!requestedId) return undefined
    const existing = await getCommunityPluginRecord(requestedId)
    if (!existing || existing.delistedAt) return undefined
    if (existing.originSpaceId !== ctx.space.id) return undefined
    const isAuthor = existing.authorUsername === ctx.actor
    if (!isAuthor && effectivePublishTier(existing) !== 'space') return undefined
    return existing.id
  }

  for (const action of plan.actions) {
    if (action.type === 'update_skin') {
      portal.skin = action.skin === null ? null : { ...(portal.skin ?? {}), ...action.skin }
    } else if (action.type === 'clear_backdrop') {
      portal.backdrop = null
    } else if (action.type === 'remove_module') {
      portal.modules = portal.modules.filter((m) => m.id !== action.moduleId)
    } else if (action.type === 'update_module') {
      portal.modules = portal.modules.map((m) =>
        m.id === action.moduleId
          ? {
              ...m,
              ...(action.title !== undefined ? { title: action.title || undefined } : {}),
              ...(action.config ? { config: { ...m.config, ...action.config } } : {}),
            }
          : m,
      )
    } else if (action.type === 'upsert_widget') {
      const targetPluginId = await resolveEditablePluginId(action.pluginId)
      const saved = await saveAuthorPlugin({
        actor: ctx.actor,
        spaceId: ctx.space.id,
        ...(targetPluginId ? { pluginId: targetPluginId } : {}),
        publishTier: 'space',
        name: action.name,
        description: action.description || action.name,
        icon: action.icon || 'puzzle',
        permissions: action.permissions,
        libs: normalizePluginLibs(action.libs),
        embedDomains: normalizeEmbedDomains(action.embedDomains),
        surfaceKinds: ['home-widget', 'page'],
        configSchema: parseConfigSchema(action.configSchema),
        code: action.code,
        note: plan.summary,
      })
      await ensureInstalledLatest(saved.pluginId)
      touchedPluginIds.push(saved.pluginId)
      updatedPluginManifests.push({
        id: saved.manifest.id,
        name: saved.manifest.name,
        description: saved.manifest.description,
        icon: saved.manifest.icon,
        surfaces: saved.manifest.surfaces,
        permissions: saved.manifest.permissions,
        configSchema: saved.manifest.configSchema,
        libs: saved.manifest.libs ?? [],
        embedDomains: saved.manifest.embedDomains ?? [],
      })

      const mergedConfig = {
        ...defaultConfigFromSchema(saved.manifest.configSchema),
        ...(action.config ?? {}),
        ...(action.hideTitle ? { hideTitle: true } : {}),
      }
      const existingIdx = portal.modules.findIndex(
        (m) => m.pluginId === saved.pluginId || (action.pluginId && m.pluginId === action.pluginId),
      )
      if (existingIdx >= 0) {
        portal.modules[existingIdx] = {
          ...portal.modules[existingIdx],
          pluginId: saved.pluginId,
          mode: 'widget',
          ...(action.title ? { title: action.title } : {}),
          config: { ...portal.modules[existingIdx].config, ...mergedConfig },
        }
      } else {
        const mod = makeModule({
          id: randomUUID(),
          pluginId: saved.pluginId,
          mode: 'widget',
          title: action.title || saved.manifest.name,
          config: mergedConfig,
        })
        if (action.position === 'top') portal.modules.unshift(mod)
        else if (typeof action.position === 'number' && Number.isFinite(action.position)) {
          const at = Math.max(0, Math.min(portal.modules.length, Math.round(action.position)))
          portal.modules.splice(at, 0, mod)
        } else {
          portal.modules.push(mod)
        }
      }
    } else if (action.type === 'set_backdrop') {
      const targetPluginId = await resolveEditablePluginId(action.pluginId)
      const saved = await saveAuthorPlugin({
        actor: ctx.actor,
        spaceId: ctx.space.id,
        ...(targetPluginId ? { pluginId: targetPluginId } : {}),
        publishTier: 'space',
        name: action.name,
        description: action.description || action.name,
        icon: 'star',
        libs: normalizePluginLibs(action.libs),
        embedDomains: normalizeEmbedDomains(action.embedDomains),
        surfaceKinds: ['space-backdrop'],
        configSchema: parseConfigSchema(action.configSchema),
        code: action.code,
        note: plan.summary,
      })
      await ensureInstalledLatest(saved.pluginId)
      touchedPluginIds.push(saved.pluginId)
      updatedPluginManifests.push({
        id: saved.manifest.id,
        name: saved.manifest.name,
        description: saved.manifest.description,
        icon: saved.manifest.icon,
        surfaces: saved.manifest.surfaces,
        permissions: saved.manifest.permissions,
        configSchema: saved.manifest.configSchema,
        libs: saved.manifest.libs ?? [],
        embedDomains: saved.manifest.embedDomains ?? [],
      })
      portal.backdrop = {
        pluginId: saved.pluginId,
        enabled: action.enabled !== false,
        interactive: action.interactive === true,
        ...(portal.backdrop?.themeMode ? { themeMode: portal.backdrop.themeMode } : {}),
        config: {
          ...defaultConfigFromSchema(saved.manifest.configSchema),
          ...(action.config ?? {}),
        },
      }
    } else if (action.type === 'upsert_overlay') {
      const targetPluginId = await resolveEditablePluginId(action.pluginId)
      const saved = await saveAuthorPlugin({
        actor: ctx.actor,
        spaceId: ctx.space.id,
        ...(targetPluginId ? { pluginId: targetPluginId } : {}),
        publishTier: 'space',
        name: action.name,
        description: action.description || action.name,
        icon: 'game',
        libs: normalizePluginLibs(action.libs),
        embedDomains: normalizeEmbedDomains(action.embedDomains),
        surfaceKinds: ['space-overlay'],
        configSchema: parseConfigSchema(action.configSchema),
        code: action.code,
        note: plan.summary,
      })
      await ensureInstalledLatest(saved.pluginId)
      touchedPluginIds.push(saved.pluginId)
      updatedPluginManifests.push({
        id: saved.manifest.id,
        name: saved.manifest.name,
        description: saved.manifest.description,
        icon: saved.manifest.icon,
        surfaces: saved.manifest.surfaces,
        permissions: saved.manifest.permissions,
        configSchema: saved.manifest.configSchema,
        libs: saved.manifest.libs ?? [],
        embedDomains: saved.manifest.embedDomains ?? [],
      })

      const overlays = [...(portal.overlays ?? [])]
      const existingIdx = overlays.findIndex(
        (o) => o.pluginId === saved.pluginId || (action.pluginId && o.pluginId === action.pluginId),
      )
      const entry: SpaceOverlayConfig = {
        id: existingIdx >= 0 ? overlays[existingIdx].id : randomUUID(),
        pluginId: saved.pluginId,
        enabled: true,
        trigger: action.trigger ?? 'button',
        ...(action.hotkey ? { hotkey: action.hotkey } : {}),
        label: action.label || saved.manifest.name.slice(0, 12),
        config: {
          ...defaultConfigFromSchema(saved.manifest.configSchema),
          ...(action.config ?? {}),
        },
      }
      if (existingIdx >= 0) overlays[existingIdx] = entry
      else overlays.push(entry)
      portal.overlays = overlays
    }
  }

  const savedPortal = await savePortalConfig(ctx.space.id, portal, ctx.actor)

  const runtimeMap = await loadSpacePluginRuntimes(ctx.space.id, touchedPluginIds)
  const runtimes: Record<
    string,
    { pluginId: string; name: string; code: string; libSources: string[]; embedDomains: string[] }
  > = {}
  for (const [id, rt] of runtimeMap) {
    runtimes[id] = {
      pluginId: rt.plugin.id,
      name: rt.plugin.name,
      code: rt.code,
      libSources: rt.libSources,
      embedDomains: rt.plugin.embedDomains ?? [],
    }
  }

  return {
    summary: plan.summary,
    portal: savedPortal,
    touchedPluginIds,
    runtimes,
    plugins: updatedPluginManifests,
  }
}

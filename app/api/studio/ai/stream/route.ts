import { apiError, assertSameOrigin } from '../../../../../lib/http'
import { requireUserFromRequest } from '../../../../../lib/session'
import {
  canAuthorInSpace,
  getCommunityPluginCode,
  getCommunityPluginRecord,
  latestSubmittedVersion,
} from '../../../../../lib/community-plugins'
import { loadEditablePortal } from '../../../../../lib/portal'
import {
  applySpaceAgentPlan,
  parseSpaceAgentPlan,
  resolveAiConnection,
  streamSpaceAgentModel,
} from '../../../../../lib/ai-space-agent'
import type { AiChatMessage } from '../../../../../lib/ai-plugin-gen'

/**
 * True Server-Sent Events streaming endpoint for the bottom AI command bar.
 * Streams real-time status/reasoning/content progress from the model, applies the
 * resulting page mutations directly to the space, and pushes back live runtimes.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
  } catch {
    return apiError('forbidden_origin', '来源不合法', 403)
  }

  let user
  try {
    user = await requireUserFromRequest(request)
  } catch {
    return apiError('unauthorized', '未登录', 401)
  }

  let body: Record<string, unknown>
  try {
    const parsed = (await request.json()) as unknown
    if (!parsed || typeof parsed !== 'object') return apiError('invalid_input', '请求格式错误', 400)
    body = parsed as Record<string, unknown>
  } catch {
    return apiError('invalid_input', '请求格式错误', 400)
  }

  const spaceId = typeof body.spaceId === 'string' ? body.spaceId : ''
  const auth = await canAuthorInSpace(spaceId, user.username)
  if (!auth.ok || !auth.space) return apiError('forbidden', '没有这个空间的编辑权限', 403)

  let conn: ReturnType<typeof resolveAiConnection>
  try {
    conn = resolveAiConnection({
      providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      model: typeof body.model === 'string' ? body.model : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      useSiteDefault: body.useSiteDefault === true,
    })
  } catch (err) {
    const code = (err as Error).message
    if (code === 'missing_api_key') return apiError(code, '请先点右下角齿轮填写 API Key', 400)
    if (code === 'invalid_base_url') return apiError(code, '接口地址格式不对', 400)
    if (code === 'invalid_model') return apiError(code, '请选择或输入模型名', 400)
    return apiError(code, '站点未配置默认 AI 模型，请填入你自己的 API Key', 400)
  }

  const messages = Array.isArray(body.messages) ? (body.messages as AiChatMessage[]) : []
  if (messages.length === 0) return apiError('empty_messages', '请输入想对页面做的修改', 400)

  const portal = await loadEditablePortal(auth.space.id, auth.space.kind)
  let focusedPlugin: {
    id: string
    name: string
    code: string
    configSchema: Record<string, unknown>
  } | null = null
  const focusedPluginId = typeof body.focusedPluginId === 'string' ? body.focusedPluginId : ''
  if (focusedPluginId) {
    const rec = await getCommunityPluginRecord(focusedPluginId)
    if (rec && !rec.delistedAt) {
      const latest = latestSubmittedVersion(rec)
      const code = latest ? (await getCommunityPluginCode(rec.id, latest.version)) ?? '' : ''
      focusedPlugin = {
        id: rec.id,
        name: rec.manifest.name,
        code,
        configSchema: rec.manifest.configSchema,
      }
    }
  }

  const ctx = {
    space: auth.space,
    actor: user.username,
    portal,
    focusedPlugin,
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          // Stream closed by client.
        }
      }

      const abort = new AbortController()
      const onClientAbort = () => abort.abort()
      request.signal.addEventListener('abort', onClientAbort)
      const timeout = setTimeout(() => abort.abort(), 120_000)

      let lastTick = 0
      try {
        send('status', { stage: 'connecting', text: `正在连接 ${conn.model}…` })
        const rawText = await streamSpaceAgentModel({
          connection: conn,
          ctx,
          messages,
          signal: abort.signal,
          onChunk: ({ kind, totalChars }) => {
            const now = Date.now()
            if (now - lastTick < 140) return
            lastTick = now
            send('status', {
              stage: kind === 'reasoning' ? 'thinking' : 'generating',
              chars: totalChars,
              text:
                kind === 'reasoning'
                  ? `正在思考方案（${totalChars} 字）…`
                  : `正在编写页面改动（已生成 ${totalChars} 字）…`,
            })
          },
        })

        send('status', { stage: 'applying', text: '正在将改动实时应用到页面…' })
        const plan = parseSpaceAgentPlan(rawText)
        const applied = await applySpaceAgentPlan(ctx, plan)
        send('done', applied)
      } catch (err) {
        const msg = err instanceof Error ? err.message : '生成失败'
        if (err instanceof Error && err.name === 'AbortError') {
          send('error', { message: '已取消或超时，请重试' })
        } else if (msg === 'ai_invalid_output' || msg === 'ai_empty_actions') {
          send('error', { message: '模型输出未能解析为页面变更，换句话或换个模型再试试' })
        } else if (msg.startsWith('ai_upstream_error:')) {
          send('error', { message: `模型接口返回错误：${msg.slice('ai_upstream_error:'.length)}` })
        } else if (msg === 'wrong_space') {
          send('error', { message: '目标插件属于其他空间，请重试让 AI 在当前空间生成定制版本' })
        } else if (msg === 'code_too_large') {
          send('error', { message: '生成的代码超出 1MB 限制，请让 AI 精简代码后重试' })
        } else if (msg === 'forbidden') {
          send('error', { message: '没有当前空间的编辑权限' })
        } else {
          send('error', { message: msg || 'AI 生成失败' })
        }
      } finally {
        clearTimeout(timeout)
        request.signal.removeEventListener('abort', onClientAbort)
        try {
          controller.close()
        } catch {
          // Already closed.
        }
      }
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  })
}

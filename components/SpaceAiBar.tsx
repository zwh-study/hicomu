'use client'

import { useEffect, useRef, useState } from 'react'
import { AI_PROVIDER_PRESETS, findAiPreset } from '@/lib/ai-presets'
import type { PortalConfig } from '@/lib/types'
import type { SerializedPluginRuntime } from './SpacePluginLayers'

interface StoredAiSettings {
  useSiteDefault: boolean
  providerId: string
  baseUrl: string
  model: string
  keysByProvider: Record<string, string>
}

export interface SpaceAiAppliedPayload {
  summary: string
  noAction?: boolean
  patchCount?: number
  nextSteps?: string[]
  portal: PortalConfig
  touchedPluginIds: string[]
  runtimes: Record<string, SerializedPluginRuntime>
  plugins: Array<{
    id: string
    name: string
    description: string
    icon: string
    surfaces: unknown[]
    permissions: string[]
    configSchema: Record<string, unknown>
    libs: string[]
    embedDomains: string[]
  }>
}

interface SpaceCreatorMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  patchCount?: number
  nextSteps?: string[]
  touchedPlugins?: Array<{ id: string; name: string }>
}

const STORAGE_KEY = 'hicomu-ai-bar-settings-v2'
const SPACE_STARTERS = [
  '把页面换成温暖的晚霞毛玻璃风格，自动适配亮暗模式',
  '添加一个柔和的星空 Canvas 动态背景',
  '添加一个极简的每日一句与打卡小部件',
]

function chatStorageKey(spaceId: string): string {
  return `hicomu-space-creator-messages-v1:${spaceId}`
}

function readSettings(siteDefaultConfigured: boolean): StoredAiSettings {
  const fallback: StoredAiSettings = {
    useSiteDefault: siteDefaultConfigured,
    providerId: 'deepseek',
    baseUrl: findAiPreset('deepseek')?.baseUrl ?? 'https://api.deepseek.com/v1',
    model: findAiPreset('deepseek')?.defaultModel ?? 'deepseek-chat',
    keysByProvider: {},
  }
  if (typeof window === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<StoredAiSettings>
    return {
      useSiteDefault:
        typeof parsed.useSiteDefault === 'boolean'
          ? parsed.useSiteDefault && siteDefaultConfigured
          : fallback.useSiteDefault,
      providerId: typeof parsed.providerId === 'string' ? parsed.providerId : fallback.providerId,
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : fallback.baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model : fallback.model,
      keysByProvider:
        parsed.keysByProvider && typeof parsed.keysByProvider === 'object'
          ? parsed.keysByProvider
          : {},
    }
  } catch {
    return fallback
  }
}

function readSpaceMessages(spaceId: string): SpaceCreatorMessage[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(chatStorageKey(spaceId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (m): m is SpaceCreatorMessage =>
          Boolean(
            m &&
              typeof m.id === 'string' &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string',
          ),
      )
      .slice(-24)
  } catch {
    return []
  }
}

/**
 * Space layout studio creator bar.
 * Shares the same multi-turn creator dialog experience as `GlobalCreatorDialog`,
 * adapted to the wide studio bottom container so entering layout studio puts the
 * user directly in creation mode for this space.
 */
export function SpaceAiBar({
  spaceId,
  spaceName,
  focusedPluginId,
  focusedPluginName,
  onFocusPlugin,
  siteAiDefault,
  canUndo,
  onUndo,
  onApplied,
}: {
  spaceId: string
  spaceName?: string
  focusedPluginId?: string
  focusedPluginName?: string
  onFocusPlugin?: (pluginId: string | undefined) => void
  siteAiDefault: { configured: boolean; providerId?: string; model?: string }
  canUndo: boolean
  onUndo: () => void
  onApplied: (payload: SpaceAiAppliedPayload) => void
}) {
  const [settings, setSettings] = useState<StoredAiSettings>(() =>
    readSettings(siteAiDefault.configured),
  )
  const [panelOpen, setPanelOpen] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<SpaceCreatorMessage[]>(() => readSpaceMessages(spaceId))
  const [busy, setBusy] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [noticeText, setNoticeText] = useState('')
  const [errorText, setErrorText] = useState('')
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState('')
  const abortRef = useRef<AbortController | null>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setMessages(readSpaceMessages(spaceId))
  }, [spaceId])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // Ignore private browsing storage restrictions.
    }
  }, [settings])

  useEffect(() => {
    try {
      localStorage.setItem(chatStorageKey(spaceId), JSON.stringify(messages.slice(-24)))
    } catch {
      // Ignore storage quota errors.
    }
  }, [spaceId, messages])

  useEffect(() => {
    if (!panelOpen) return
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [panelOpen, messages, statusText])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current)
    }
  }, [])

  const activePreset = findAiPreset(settings.providerId)
  const currentKey = settings.keysByProvider[settings.providerId] ?? ''

  function showNotice(text: string, durationMs = 6000) {
    setNoticeText(text)
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setNoticeText(''), durationMs)
  }

  async function runConnectionTest() {
    if (testing) return
    setTesting(true)
    setTestResult('')
    setErrorText('')
    try {
      const res = await fetch('/api/studio/ai/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          useSiteDefault: settings.useSiteDefault,
          providerId: settings.providerId,
          baseUrl: settings.baseUrl,
          model: settings.model,
          apiKey: settings.useSiteDefault ? undefined : currentKey,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        latencyMs?: number
        model?: string
        message?: string
      }
      if (res.ok && data.ok) {
        setTestResult(`连接正常 · ${data.model} (${data.latencyMs}ms)`)
      } else {
        setTestResult(data.message || '连接失败，请检查配置')
      }
    } catch {
      setTestResult('网络异常，无法连接')
    } finally {
      setTesting(false)
    }
  }

  function stopStreaming() {
    abortRef.current?.abort()
    abortRef.current = null
    setBusy(false)
    setStatusText('')
  }

  async function sendPrompt(promptText: string) {
    const text = promptText.trim()
    if (!text || busy) return

    if (!settings.useSiteDefault && activePreset?.requiresKey && !currentKey.trim()) {
      setConfigOpen(true)
      setErrorText('请先填写你的 API Key（仅保存在本机浏览器）')
      return
    }

    const userMsg: SpaceCreatorMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
    }
    const nextMessages = [...messages, userMsg].slice(-24)
    setMessages(nextMessages)
    setPanelOpen(true)
    setInput('')
    setBusy(true)
    setErrorText('')
    setNoticeText('')
    setStatusText(`正在连接 ${settings.useSiteDefault ? siteAiDefault.model || 'AI' : settings.model}…`)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch('/api/studio/ai/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'space',
          spaceId,
          focusedPluginId,
          useSiteDefault: settings.useSiteDefault,
          providerId: settings.providerId,
          baseUrl: settings.baseUrl,
          model: settings.model,
          apiKey: settings.useSiteDefault ? undefined : currentKey,
          messages: nextMessages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string }
        setErrorText(errData.message || `请求失败 (${res.status})`)
        setInput(text)
        return
      }

      if (!res.body) {
        setErrorText('服务端未返回流式响应')
        setInput(text)
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let currentEvent = 'message'

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() ?? ''

        for (const chunk of parts) {
          let ev = currentEvent
          let dataLine = ''
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) ev = line.slice(6).trim()
            else if (line.startsWith('data:')) dataLine += line.slice(5).trim()
          }
          if (!dataLine) continue
          let parsed: Record<string, unknown>
          try {
            parsed = JSON.parse(dataLine) as Record<string, unknown>
          } catch {
            continue
          }

          if (ev === 'status') {
            if (typeof parsed.text === 'string') setStatusText(parsed.text)
          } else if (ev === 'error') {
            setErrorText(typeof parsed.message === 'string' ? parsed.message : '生成失败')
            setInput(text)
          } else if (ev === 'done') {
            const payload = parsed as unknown as SpaceAiAppliedPayload
            const nextSteps = Array.isArray(payload.nextSteps)
              ? payload.nextSteps.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
              : []
            const touchedPlugins = Array.isArray(payload.plugins)
              ? payload.plugins.map((p) => ({ id: p.id, name: p.name }))
              : []
            setMessages((prev) => [
              ...prev.slice(-23),
              {
                id: `a-${Date.now()}`,
                role: 'assistant',
                content: payload.summary,
                ...(typeof payload.patchCount === 'number' && payload.patchCount > 0
                  ? { patchCount: payload.patchCount }
                  : {}),
                ...(nextSteps.length > 0 ? { nextSteps } : {}),
                ...(touchedPlugins.length > 0 ? { touchedPlugins } : {}),
              },
            ])
            if (payload.noAction) {
              showNotice(payload.summary, 10_000)
            } else {
              onApplied(payload)
              showNotice(payload.summary)
            }
          }
          currentEvent = 'message'
        }
      }
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setErrorText('网络中断，请稍后重试')
        setInput(text)
      }
    } finally {
      abortRef.current = null
      setBusy(false)
      setStatusText('')
    }
  }

  return (
    <div className="hc-aibar-anchor">
      {!panelOpen && busy && statusText ? (
        <div className="hc-aibar-toast hc-aibar-toast-live" role="status">
          <span className="hc-aibar-dot" aria-hidden="true" />
          <span>{statusText}</span>
        </div>
      ) : !panelOpen && errorText ? (
        <div className="hc-aibar-toast hc-aibar-toast-err" role="alert">
          <span>{errorText}</span>
          <button type="button" className="hc-aibar-dismiss" onClick={() => setErrorText('')}>
            关闭
          </button>
        </div>
      ) : !panelOpen && noticeText ? (
        <div className="hc-aibar-toast hc-aibar-toast-ok" role="status">
          <span>{noticeText}</span>
        </div>
      ) : null}

      <section className="hc-card hc-aibar-panel" aria-label="空间创作对话">
        <header className="hc-creator-head">
          <div className="hc-creator-title">
            <span className="hc-creator-badge">✦ 创作对话</span>
            <span className="hc-hint" style={{ margin: 0 }}>
              {spaceName ? `目标：${spaceName}` : '当前空间'}
            </span>
          </div>
          <div className="hc-creator-head-actions">
            {canUndo && !busy ? (
              <button type="button" className="hc-text-button" onClick={onUndo} title="撤销上一步改动">
                撤销
              </button>
            ) : null}
            <button
              type="button"
              className={`hc-text-button${configOpen ? ' hc-creator-btn-active' : ''}`}
              onClick={() => setConfigOpen((v) => !v)}
            >
              模型
            </button>
            {messages.length > 0 ? (
              <button
                type="button"
                className="hc-text-button"
                onClick={() => setMessages([])}
                disabled={busy}
              >
                清空
              </button>
            ) : null}
            <button
              type="button"
              className="hc-text-button"
              onClick={() => setPanelOpen((v) => !v)}
            >
              {panelOpen ? '收起对话' : `展开对话${messages.length > 0 ? ` (${messages.length})` : ''}`}
            </button>
          </div>
        </header>

        {focusedPluginId ? (
          <div className="hc-creator-focus">
            <span>
              正在修改插件：<strong>{focusedPluginName || focusedPluginId}</strong>
            </span>
            {onFocusPlugin ? (
              <button
                type="button"
                className="hc-text-button"
                onClick={() => onFocusPlugin(undefined)}
              >
                退出聚焦
              </button>
            ) : null}
          </div>
        ) : null}

        {configOpen ? (
          <div className="hc-creator-config" role="dialog" aria-label="AI 模型配置">
            {siteAiDefault.configured ? (
              <label className="hc-checkbox">
                <input
                  type="checkbox"
                  checked={settings.useSiteDefault}
                  onChange={(e) => setSettings((s) => ({ ...s, useSiteDefault: e.target.checked }))}
                />
                使用站点默认模型（{siteAiDefault.model}）
              </label>
            ) : null}

            {!settings.useSiteDefault ? (
              <div className="hc-aibar-popover-fields">
                <label className="hc-field">
                  服务商
                  <select
                    className="hc-input"
                    value={settings.providerId}
                    onChange={(e) => {
                      const nextId = e.target.value
                      const p = findAiPreset(nextId)
                      setSettings((s) => ({
                        ...s,
                        providerId: nextId,
                        baseUrl: p?.baseUrl ?? s.baseUrl,
                        model: p?.defaultModel ?? s.model,
                      }))
                      setTestResult('')
                    }}
                  >
                    {AI_PROVIDER_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="hc-field">
                  模型名（可直接输入任意最新模型）
                  <input
                    className="hc-input"
                    list="hc-aibar-models"
                    value={settings.model}
                    placeholder="例如 deepseek-chat / gpt-5 / claude-sonnet-4-5"
                    onChange={(e) => setSettings((s) => ({ ...s, model: e.target.value }))}
                  />
                  <datalist id="hc-aibar-models">
                    {(activePreset?.models ?? []).map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </label>

                <label className="hc-field">
                  API Key（仅存本机浏览器）
                  <input
                    className="hc-input"
                    type="password"
                    placeholder={activePreset?.requiresKey ? 'sk-...' : '本地模型可留空'}
                    value={currentKey}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        keysByProvider: { ...s.keysByProvider, [s.providerId]: e.target.value },
                      }))
                    }
                  />
                </label>

                <label className="hc-field">
                  接口地址
                  <input
                    className="hc-input"
                    value={settings.baseUrl}
                    placeholder="https://api.deepseek.com/v1"
                    onChange={(e) => setSettings((s) => ({ ...s, baseUrl: e.target.value }))}
                  />
                </label>
              </div>
            ) : null}

            <div className="hc-aibar-popover-foot">
              <button
                type="button"
                className="hc-text-button"
                disabled={testing}
                onClick={() => void runConnectionTest()}
              >
                {testing ? '测试中…' : '测试连接'}
              </button>
              {testResult ? <span className="hc-hint" style={{ margin: 0 }}>{testResult}</span> : null}
            </div>
          </div>
        ) : null}

        {panelOpen ? (
          <div className="hc-creator-messages" ref={listRef}>
            {messages.length === 0 ? (
              <div className="hc-creator-empty">
                <p className="hc-hint" style={{ margin: 0 }}>
                  {`正在对「${spaceName || '当前空间'}」进行实时装扮与插件创作，对话结果将直接应用到画布。`}
                </p>
                <div className="hc-creator-starters">
                  {SPACE_STARTERS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="hc-creator-starter"
                      onClick={() => void sendPrompt(s)}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`hc-creator-msg hc-creator-msg-${m.role}`}>
                  <div className="hc-creator-bubble">
                    {m.patchCount && m.patchCount > 0 ? (
                      <span className="hc-hint" style={{ display: 'block', marginBottom: 4, fontSize: 11 }}>
                        ✦ 局部精确修补 {m.patchCount} 处（未重写整份代码）
                      </span>
                    ) : null}
                    {m.content}
                  </div>
                  {m.touchedPlugins && m.touchedPlugins.length > 0 ? (
                    <div className="hc-creator-msg-actions">
                      {m.touchedPlugins.map((tp) => (
                        <div key={tp.id} className="hc-creator-plugin-chip">
                          <span>{tp.name}</span>
                          {onFocusPlugin ? (
                            <button
                              type="button"
                              className="hc-text-button"
                              onClick={() => onFocusPlugin(tp.id)}
                            >
                              继续改
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {m.nextSteps && m.nextSteps.length > 0 ? (
                    <div className="hc-creator-next-steps">
                      {m.nextSteps.map((step) => (
                        <button
                          key={step}
                          type="button"
                          className="hc-layer-pill"
                          disabled={busy}
                          onClick={() => void sendPrompt(step)}
                        >
                          {step}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))
            )}
            {busy && statusText ? (
              <div className="hc-creator-status">
                <span className="hc-aibar-dot" aria-hidden="true" />
                <span>{statusText}</span>
              </div>
            ) : null}
            {errorText ? (
              <div className="hc-creator-error">
                <span>{errorText}</span>
                <button type="button" className="hc-text-button" onClick={() => setErrorText('')}>
                  关闭
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <form
          className="hc-creator-form"
          onSubmit={(e) => {
            e.preventDefault()
            void sendPrompt(input)
          }}
        >
          <textarea
            className="hc-input hc-creator-textarea"
            rows={3}
            disabled={busy}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void sendPrompt(input)
              }
            }}
            placeholder={
              focusedPluginId
                ? `告诉 AI 如何修改「${focusedPluginName || focusedPluginId}」（Enter 发送，Shift+Enter 换行）`
                : '描述你想如何装扮当前空间，或加个什么小部件（Enter 发送，Shift+Enter 换行）…'
            }
          />
          <div className="hc-creator-form-foot">
            <span className="hc-hint" style={{ margin: 0 }}>
              Enter 发送 · Shift+Enter 换行
            </span>
            {busy ? (
              <button type="button" className="hc-button hc-button-secondary" onClick={stopStreaming}>
                停止
              </button>
            ) : (
              <button type="submit" className="hc-button" disabled={!input.trim()}>
                发送
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  )
}

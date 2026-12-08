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

const STORAGE_KEY = 'hicomu-ai-bar-settings-v2'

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

/**
 * Minimalist fixed-bottom AI command bar.
 * Whatever the user types streams directly to the Space AI Agent and mutates the live
 * page in place — skin, backdrop, widgets, easter-eggs, or layout — with instant undo.
 */
export function SpaceAiBar({
  spaceId,
  focusedPluginId,
  siteAiDefault,
  canUndo,
  onUndo,
  onApplied,
}: {
  spaceId: string
  focusedPluginId?: string
  siteAiDefault: { configured: boolean; providerId?: string; model?: string }
  canUndo: boolean
  onUndo: () => void
  onApplied: (payload: SpaceAiAppliedPayload) => void
}) {
  const [settings, setSettings] = useState<StoredAiSettings>(() =>
    readSettings(siteAiDefault.configured),
  )
  const [configOpen, setConfigOpen] = useState(false)
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([])
  const [busy, setBusy] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [noticeText, setNoticeText] = useState('')
  const [errorText, setErrorText] = useState('')
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState('')
  const abortRef = useRef<AbortController | null>(null)
  const noticeTimerRef = useRef<number | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // Ignore private browsing storage restrictions.
    }
  }, [settings])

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

  async function submit(event?: React.FormEvent) {
    event?.preventDefault()
    const text = input.trim()
    if (!text || busy) return

    if (!settings.useSiteDefault && activePreset?.requiresKey && !currentKey.trim()) {
      setConfigOpen(true)
      setErrorText('请先填写你的 API Key（仅保存在本机浏览器）')
      return
    }

    setBusy(true)
    setErrorText('')
    setNoticeText('')
    setStatusText(`正在连接 ${settings.useSiteDefault ? siteAiDefault.model || 'AI' : settings.model}…`)
    const nextHistory = [...history.slice(-8), { role: 'user' as const, content: text }]
    setInput('')

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch('/api/studio/ai/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          spaceId,
          focusedPluginId,
          useSiteDefault: settings.useSiteDefault,
          providerId: settings.providerId,
          baseUrl: settings.baseUrl,
          model: settings.model,
          apiKey: settings.useSiteDefault ? undefined : currentKey,
          messages: nextHistory,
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
            setHistory([...nextHistory, { role: 'assistant', content: payload.summary }])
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
      {/* Subtle floating status / feedback pill directly above the bar */}
      {busy && statusText ? (
        <div className="hc-aibar-toast hc-aibar-toast-live" role="status">
          <span className="hc-aibar-dot" aria-hidden="true" />
          <span>{statusText}</span>
        </div>
      ) : errorText ? (
        <div className="hc-aibar-toast hc-aibar-toast-err" role="alert">
          <span>{errorText}</span>
          <button type="button" className="hc-aibar-dismiss" onClick={() => setErrorText('')}>
            关闭
          </button>
        </div>
      ) : noticeText ? (
        <div className="hc-aibar-toast hc-aibar-toast-ok" role="status">
          <span>{noticeText}</span>
        </div>
      ) : null}

      {/* Clean Model Config Popover */}
      {configOpen ? (
        <div className="hc-aibar-popover" role="dialog" aria-label="AI 模型配置">
          <div className="hc-aibar-popover-head">
            <strong>模型设置</strong>
            <button type="button" className="hc-text-button" onClick={() => setConfigOpen(false)}>
              完成
            </button>
          </div>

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

      {/* Minimalist Fixed Bottom Command Bar */}
      <form className="hc-aibar" onSubmit={(e) => void submit(e)}>
        <input
          className="hc-aibar-input"
          type="text"
          disabled={busy}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="告诉 AI 你想怎样改变这个页面（如：背景换成星空毛玻璃、加一个读书打卡卡片）"
        />

        {canUndo && !busy ? (
          <button
            type="button"
            className="hc-aibar-icon-btn"
            onClick={onUndo}
            title="撤销上一步改动"
          >
            撤销
          </button>
        ) : null}

        <button
          type="button"
          className={`hc-aibar-icon-btn${configOpen ? ' hc-aibar-icon-btn-active' : ''}`}
          onClick={() => setConfigOpen((v) => !v)}
          title="配置 AI 模型与 API Key"
        >
          模型
        </button>

        {busy ? (
          <button type="button" className="hc-aibar-send hc-aibar-stop" onClick={stopStreaming}>
            停止
          </button>
        ) : (
          <button type="submit" className="hc-aibar-send" disabled={!input.trim()}>
            应用
          </button>
        )}
      </form>
    </div>
  )
}

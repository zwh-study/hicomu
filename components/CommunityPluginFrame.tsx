'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  PLUGIN_MESSAGE_CALL,
  PLUGIN_MESSAGE_CLOSE,
  PLUGIN_MESSAGE_CONFIG,
  PLUGIN_MESSAGE_ERROR,
  PLUGIN_MESSAGE_RESIZE,
  PLUGIN_MESSAGE_RESULT,
  PLUGIN_MESSAGE_THEME,
  buildPluginSrcDoc,
  formatThemeVarsCss,
  type PluginRenderMode,
} from '@/lib/plugin-runtime'
import type { SpaceKind } from '@/lib/types'

const MIRRORED_THEME_VARS = [
  '--hc-primary',
  '--hc-primary-ink',
  '--hc-primary-soft',
  '--hc-primary-tint',
  '--hc-bg',
  '--hc-surface',
  '--hc-surface-elevated',
  '--hc-surface-subtle',
  '--hc-text',
  '--hc-ink-2',
  '--hc-ink-3',
  '--hc-border',
  '--hc-border-strong',
  '--hc-radius',
  '--hc-danger',
  '--hc-warn',
  '--hc-success',
]

function readHostTheme(): { vars: Record<string, string>; colorScheme: 'light' | 'dark' } {
  if (typeof window === 'undefined') return { vars: {}, colorScheme: 'light' }
  const root = document.querySelector('.hc-app') ?? document.documentElement
  const computed = window.getComputedStyle(root)
  const vars: Record<string, string> = {}
  for (const name of MIRRORED_THEME_VARS) {
    const val = computed.getPropertyValue(name).trim()
    if (val) vars[name] = val
  }
  const toneAttr = root.getAttribute('data-space-tone')
  const attr = toneAttr === 'dark' || toneAttr === 'light' ? toneAttr : root.getAttribute('data-theme')
  const colorScheme: 'light' | 'dark' =
    attr === 'dark' || attr === 'light'
      ? attr
      : window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
  return { vars, colorScheme }
}

export interface PluginRpcLogEntry {
  id: number
  ts: number
  method: string
  params: Record<string, unknown>
  ok: boolean
  result?: unknown
  error?: string
}

export interface PluginRuntimeErrorInfo {
  message: string
  line: number
  col: number
  ts: number
}

/**
 * Runs one custom plugin in an opaque-origin iframe (`allow-scripts`, never `allow-same-origin`).
 *
 * Supports all Phase A surfaces:
 *   - `page` (full standalone plugin page under `/c|h/<slug>/p/<pluginId>`)
 *   - `widget` (embedded inline block inside portal with ResizeObserver auto-height)
 *   - `backdrop` (full-bleed space background layer)
 *   - `overlay` (floating interactive overlay / easter-egg)
 *
 * Also mirrors `--hc-*` host theme tokens live and forwards instance config changes via
 * postMessage without reloading the iframe.
 */
export default function CommunityPluginFrame({
  html,
  title,
  className,
  spaceId,
  spaceKind = 'community',
  pluginId,
  allowApi = true,
  mode = 'page',
  libSources,
  embedDomains,
  instanceConfig,
  hostTheme,
  defaultHeight = 320,
  mockHandler,
  onRuntimeError,
  onRpcLog,
  onClose,
}: {
  html: string
  title: string
  className?: string
  spaceId?: string
  spaceKind?: SpaceKind
  pluginId?: string
  allowApi?: boolean
  mode?: PluginRenderMode
  libSources?: string[]
  embedDomains?: string[]
  instanceConfig?: Record<string, unknown>
  /** Explicit host light/dark tone when already known (avoids initial DOM race). */
  hostTheme?: 'light' | 'dark'
  defaultHeight?: number
  /** Optional local draft handler used by Studio preview so plugins work interactively. */
  mockHandler?: (method: string, params: Record<string, unknown>) => Promise<unknown> | unknown
  onRuntimeError?: (error: PluginRuntimeErrorInfo) => void
  onRpcLog?: (entry: PluginRpcLogEntry) => void
  onClose?: () => void
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const initialConfigRef = useRef(instanceConfig)
  const [widgetHeight, setWidgetHeight] = useState<number>(defaultHeight)
  const [runtimeError, setRuntimeError] = useState<PluginRuntimeErrorInfo | null>(null)
  const windowRef = useRef({ start: 0, count: 0 })
  const inflightRef = useRef(0)
  const logSeqRef = useRef(0)

  const initialTheme = useMemo(() => readHostTheme(), [])
  const initialThemeModeRef = useRef<'light' | 'dark'>(hostTheme ?? initialTheme.colorScheme)
  if (hostTheme) {
    // Capture the first authoritative hostTheme before iframe finishes building.
    initialThemeModeRef.current = hostTheme
  }
  const libsKey = (libSources ?? []).map((s) => s.length).join(',')
  const embedsKey = (embedDomains ?? []).join(',')

  const srcDoc = useMemo(() => {
    const initialMode = initialThemeModeRef.current
    return buildPluginSrcDoc(html, {
      libSources,
      embedDomains,
      themeVars: initialTheme.vars,
      // IMPORTANT: In Chromium, if an iframe's document color-scheme differs from the
      // embedder element's color-scheme, the browser forces an OPAQUE white/black canvas
      // backdrop instead of transparency! Keeping both the backdrop/widget iframe element
      // and its document at `color-scheme: normal` guarantees 100% transparency in all modes.
      colorScheme:
        mode === 'backdrop' || mode === 'widget' || mode === 'page' ? 'normal' : initialMode,
      themeMode: initialMode,
      instanceConfig: initialConfigRef.current,
      autoResize: mode === 'widget',
      mode,
    })
    // Intentionally exclude instanceConfig & hostTheme: live edits/theme changes push via postMessage without reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, libsKey, embedsKey, initialTheme, mode])

  // Clear stale runtime error whenever a fresh document is built.
  useEffect(() => {
    setRuntimeError(null)
  }, [srcDoc])

  // Simple content fingerprint so changing HTML/libs/embeds guarantees a clean iframe mount.
  const frameKey = useMemo(() => {
    let h = 2166136261
    for (let i = 0; i < srcDoc.length; i++) {
      h ^= srcDoc.charCodeAt(i)
      h = Math.imul(h, 16777619)
    }
    return `${mode}-${h >>> 0}`
  }, [mode, srcDoc])

  // Push live config changes into the running iframe without reloading it.
  useEffect(() => {
    initialConfigRef.current = instanceConfig
    const frame = frameRef.current
    if (!frame?.contentWindow || !instanceConfig) return
    frame.contentWindow.postMessage(
      { __hez_plugin: PLUGIN_MESSAGE_CONFIG, config: instanceConfig },
      '*',
    )
  }, [instanceConfig])

  const pushTheme = useCallback(() => {
    const frame = frameRef.current
    if (!frame?.contentWindow) return
    const { vars, colorScheme: domScheme } = readHostTheme()
    const colorScheme = hostTheme ?? domScheme
    const effectiveScheme =
      mode === 'backdrop' || mode === 'widget' || mode === 'page' ? 'normal' : colorScheme
    frame.contentWindow.postMessage(
      {
        __hez_plugin: PLUGIN_MESSAGE_THEME,
        colorScheme,
        vars,
        css: formatThemeVarsCss(vars, effectiveScheme),
      },
      '*',
    )
  }, [hostTheme, mode])

  // Immediately push when hostTheme prop changes (e.g. Studio light/dark toggle or space tone update).
  useEffect(() => {
    pushTheme()
  }, [pushTheme])

  // Keep mirrored `--hc-*` CSS vars & light/dark mode synchronized with the host shell.
  useEffect(() => {
    const root = document.querySelector('.hc-app') ?? document.documentElement
    const observer = new MutationObserver(pushTheme)
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-space-tone', 'data-space-immersed', 'style', 'class'],
    })
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', pushTheme)
    return () => {
      observer.disconnect()
      mq.removeEventListener('change', pushTheme)
    }
  }, [pushTheme])

  useEffect(() => {
    function reply(frame: HTMLIFrameElement, rid: number, body: Record<string, unknown>) {
      frame.contentWindow?.postMessage(
        { __hez_plugin: PLUGIN_MESSAGE_RESULT, rid, ...body },
        '*',
      )
    }

    function rateLimited(): boolean {
      const now = Date.now()
      const bucket = windowRef.current
      if (now - bucket.start > 10_000) {
        bucket.start = now
        bucket.count = 0
      }
      bucket.count += 1
      return bucket.count > 80
    }

    function onMessage(event: MessageEvent) {
      const frame = frameRef.current
      if (!frame || event.source !== frame.contentWindow) return
      const data = event.data as Record<string, unknown> | null
      if (!data || typeof data !== 'object') return

      if (data.__hez_plugin === PLUGIN_MESSAGE_RESIZE && mode === 'widget') {
        const h = typeof data.height === 'number' && Number.isFinite(data.height) ? data.height : 0
        if (h > 0) {
          setWidgetHeight(Math.max(64, Math.min(1600, Math.ceil(h))))
        }
        return
      }

      if (data.__hez_plugin === PLUGIN_MESSAGE_CLOSE) {
        onClose?.()
        return
      }

      if (data.__hez_plugin === PLUGIN_MESSAGE_ERROR) {
        const info: PluginRuntimeErrorInfo = {
          message: typeof data.message === 'string' ? data.message : '插件脚本运行出错',
          line: typeof data.line === 'number' ? data.line : 0,
          col: typeof data.col === 'number' ? data.col : 0,
          ts: Date.now(),
        }
        setRuntimeError(info)
        onRuntimeError?.(info)
        return
      }

      if (data.__hez_plugin !== PLUGIN_MESSAGE_CALL) return
      const rid = typeof data.rid === 'number' && Number.isFinite(data.rid) ? data.rid : -1
      if (rid < 0) return

      const method = typeof data.method === 'string' ? data.method : ''
      if (!method || method.length > 64) {
        reply(frame, rid, { ok: false, error: '接口名不对' })
        return
      }
      const params =
        typeof data.params === 'object' && data.params !== null && !Array.isArray(data.params)
          ? (data.params as Record<string, unknown>)
          : {}

      // Draft preview mock bridge (used in Studio so interactive plugins actually run).
      if (mockHandler) {
        void (async () => {
          const logId = ++logSeqRef.current
          try {
            const result = await mockHandler(method, params)
            reply(frame, rid, { ok: true, result })
            onRpcLog?.({ id: logId, ts: Date.now(), method, params, ok: true, result })
          } catch (err) {
            const msg = err instanceof Error ? err.message : '模拟调用失败'
            reply(frame, rid, { ok: false, error: msg })
            onRpcLog?.({ id: logId, ts: Date.now(), method, params, ok: false, error: msg })
          }
        })()
        return
      }

      if (!allowApi || !spaceId || !pluginId) {
        reply(frame, rid, { ok: false, error: '预览模式不能调用接口' })
        return
      }
      if (rateLimited()) {
        reply(frame, rid, { ok: false, error: '接口调用太频繁，请稍后再试' })
        return
      }
      if (inflightRef.current >= 12) {
        reply(frame, rid, { ok: false, error: '同时进行的接口调用太多' })
        return
      }

      let payload: string
      try {
        payload = JSON.stringify({ method, params })
      } catch {
        reply(frame, rid, { ok: false, error: '参数不对' })
        return
      }
      if (payload.length > 64 * 1024) {
        reply(frame, rid, { ok: false, error: '参数太大' })
        return
      }

      const callUrl =
        spaceKind === 'explore'
          ? `/api/explore/plugins/${encodeURIComponent(pluginId)}/call`
          : `${spaceKind === 'home' ? '/api/homes' : '/api/communities'}/${encodeURIComponent(spaceId)}/plugins/${encodeURIComponent(pluginId)}/call`
      inflightRef.current += 1
      void (async () => {
        const logId = ++logSeqRef.current
        try {
          const res = await fetch(callUrl, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: payload,
            },
          )
          const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
          if (res.ok && body?.ok === true) {
            reply(frame, rid, { ok: true, result: body.result })
            onRpcLog?.({ id: logId, ts: Date.now(), method, params, ok: true, result: body.result })
          } else {
            const errMsg = typeof body?.error === 'string' ? body.error : '接口调用失败'
            reply(frame, rid, { ok: false, error: errMsg })
            onRpcLog?.({ id: logId, ts: Date.now(), method, params, ok: false, error: errMsg })
          }
        } catch {
          reply(frame, rid, { ok: false, error: '网络出错，请稍后再试' })
          onRpcLog?.({ id: logId, ts: Date.now(), method, params, ok: false, error: '网络出错' })
        } finally {
          inflightRef.current -= 1
        }
      })()
    }

    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [allowApi, mockHandler, mode, onClose, onRpcLog, onRuntimeError, pluginId, spaceId, spaceKind])

  const iframeStyle: React.CSSProperties | undefined =
    mode === 'widget'
      ? { height: `${widgetHeight}px`, minHeight: '64px', width: '100%', border: 0, display: 'block', colorScheme: 'normal' }
      : mode === 'backdrop'
        ? { width: '100%', height: '100%', border: 0, display: 'block', colorScheme: 'normal', background: 'transparent' }
        : mode === 'page'
          ? { colorScheme: 'normal', background: 'transparent' }
          : undefined

  return (
    <div className={mode === 'widget' ? 'hc-plugin-widget-wrap' : mode === 'backdrop' ? 'hc-plugin-backdrop-wrap' : undefined}>
      {runtimeError && mode !== 'backdrop' ? (
        <div className="hc-plugin-error-bar" role="alert">
          <span>插件「{title}」运行出错：{runtimeError.message}</span>
          <button type="button" className="hc-text-button" onClick={() => setRuntimeError(null)}>
            忽略
          </button>
        </div>
      ) : null}
      <iframe
        key={frameKey}
        ref={frameRef}
        className={className}
        style={iframeStyle}
        title={title}
        srcDoc={srcDoc}
        onLoad={pushTheme}
        // Opaque origin: never add `allow-same-origin`.
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
      />
    </div>
  )
}

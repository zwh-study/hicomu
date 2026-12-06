'use client'

import { useEffect, useMemo, useRef } from 'react'
import { PLUGIN_MESSAGE_CALL, PLUGIN_MESSAGE_RESULT, buildPluginSrcDoc } from '@/lib/plugin-runtime'

/**
 * Runs one community plugin in an opaque-origin iframe.
 *
 * This is the only place a community plugin's JS executes. The rules are the program
 * sandbox's rules plus a deny-by-default host API:
 *   - no `allow-same-origin` (that pairing with allow-scripts would erase the sandbox);
 *   - no popups / top navigation / downloads;
 *   - the document's CSP blocks every network destination (lib/plugin-runtime);
 *   - postMessage is accepted only from *this* iframe, and every call goes through the
 *     server's allowlist. The iframe never gets a session, a file path or a raw API.
 *
 * `allowApi={false}` is the author/site-admin preview mode: static UI and scripts still
 * run, but every RPC is rejected so a pending version cannot mutate real data.
 */
export default function CommunityPluginFrame({
  html,
  title,
  className,
  spaceId,
  pluginId,
  allowApi = true,
}: {
  html: string
  title: string
  className?: string
  spaceId?: string
  pluginId?: string
  allowApi?: boolean
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const srcDoc = useMemo(() => buildPluginSrcDoc(html), [html])
  const windowRef = useRef({ start: 0, count: 0 })
  const inflightRef = useRef(0)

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
      // ★ Only this frame may call the host API. Another plugin or the page itself
      // posting the same shape must be ignored.
      if (!frame || event.source !== frame.contentWindow) return
      const data = event.data as Record<string, unknown> | null
      if (!data || typeof data !== 'object') return
      if (data.__hez_plugin !== PLUGIN_MESSAGE_CALL) return
      const rid = typeof data.rid === 'number' && Number.isFinite(data.rid) ? data.rid : -1
      if (rid < 0) return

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

      const method = typeof data.method === 'string' ? data.method : ''
      if (!method || method.length > 64) {
        reply(frame, rid, { ok: false, error: '接口名不对' })
        return
      }
      const params =
        typeof data.params === 'object' && data.params !== null && !Array.isArray(data.params)
          ? (data.params as Record<string, unknown>)
          : {}
      let payload: string
      try {
        payload = JSON.stringify({ method, params })
      } catch {
        reply(frame, rid, { ok: false, error: '参数不对' })
        return
      }
      // The server also caps the request; this keeps a runaway plugin from filling the
      // network tab before it gets there.
      if (payload.length > 64 * 1024) {
        reply(frame, rid, { ok: false, error: '参数太大' })
        return
      }

      inflightRef.current += 1
      void (async () => {
        try {
          const res = await fetch(
            `/api/communities/${encodeURIComponent(spaceId)}/plugins/${encodeURIComponent(pluginId)}/call`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: payload,
            },
          )
          const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
          if (res.ok && body?.ok === true) {
            reply(frame, rid, { ok: true, result: body.result })
          } else {
            const error =
              typeof body?.message === 'string' && body.message
                ? body.message
                : typeof body?.error === 'string' && body.error
                  ? body.error
                  : '接口调用失败'
            reply(frame, rid, { ok: false, error })
          }
        } catch {
          reply(frame, rid, { ok: false, error: '网络连接失败，请重试' })
        } finally {
          inflightRef.current = Math.max(0, inflightRef.current - 1)
        }
      })()
    }

    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [allowApi, spaceId, pluginId])

  return (
    <iframe
      ref={frameRef}
      className={className}
      title={title}
      srcDoc={srcDoc}
      sandbox="allow-scripts allow-forms allow-modals"
      referrerPolicy="no-referrer"
      style={{ background: 'transparent' }}
    />
  )
}

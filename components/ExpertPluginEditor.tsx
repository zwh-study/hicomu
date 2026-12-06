'use client'

import { useEffect, useRef, useState } from 'react'
import {
  DEFAULT_EMBED_DOMAINS,
  PLUGIN_LIB_CATALOG,
  PLUGIN_LIB_IDS,
  normalizeEmbedDomains,
  parseConfigSchema,
} from '@/lib/community-plugin-shared'
import type { PluginLibId, PluginManifest } from '@/lib/types'

/**
 * In-place Expert Mode editor for any custom plugin directly inside the live canvas.
 * Typing updates the live iframe on the page after a 300ms debounce so every edit is
 * immediately visible (WYSIWYG). Saving persists a new version snapshot and upgrades
 * the space's pinned install.
 */
export function ExpertPluginEditor({
  spaceId,
  plugin,
  initialCode,
  onLivePreviewChange,
  onSaved,
}: {
  spaceId: string
  plugin: PluginManifest
  initialCode: string
  onLivePreviewChange: (patch: {
    pluginId: string
    code: string
    embedDomains: string[]
    configSchema: Record<string, unknown>
  }) => void
  onSaved: (saved: {
    pluginId: string
    version: string
    code: string
    manifest: PluginManifest
  }) => void
}) {
  const [code, setCode] = useState(initialCode)
  const [libs, setLibs] = useState<PluginLibId[]>(plugin.libs ?? [])
  const [embedText, setEmbedText] = useState((plugin.embedDomains ?? []).join(', '))
  const [schemaText, setSchemaText] = useState(() => JSON.stringify(plugin.configSchema ?? { type: 'object', properties: {} }, null, 2))
  const [schemaErr, setSchemaErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const debounceRef = useRef<number | null>(null)

  // Keep synced when AI updates the plugin externally.
  useEffect(() => {
    setCode(initialCode)
  }, [initialCode])

  useEffect(() => {
    setSchemaText(JSON.stringify(plugin.configSchema ?? { type: 'object', properties: {} }, null, 2))
    setEmbedText((plugin.embedDomains ?? []).join(', '))
    setLibs(plugin.libs ?? [])
  }, [plugin])

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current)
    }
  }, [])

  function scheduleLivePreview(nextCode: string, nextEmbedText: string, nextSchemaText: string) {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => {
      let nextSchema = plugin.configSchema
      try {
        const parsed = JSON.parse(nextSchemaText) as Record<string, unknown>
        nextSchema = parseConfigSchema(parsed) as unknown as Record<string, unknown>
      } catch {
        // Keep last valid schema while user is mid-typing.
      }
      onLivePreviewChange({
        pluginId: plugin.id,
        code: nextCode,
        embedDomains: normalizeEmbedDomains(nextEmbedText.split(/[\s,，]+/).filter(Boolean)),
        configSchema: nextSchema,
      })
    }, 300)
  }

  async function saveCode() {
    if (saving) return
    setSaving(true)
    setMsg('')
    setErr('')
    let parsedSchema = plugin.configSchema
    try {
      parsedSchema = parseConfigSchema(JSON.parse(schemaText)) as unknown as Record<string, unknown>
    } catch {
      setErr('configSchema JSON 格式不对')
      setSaving(false)
      return
    }
    const embedDomains = normalizeEmbedDomains(embedText.split(/[\s,，]+/).filter(Boolean))
    try {
      const res = await fetch('/api/studio/plugins', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          spaceId,
          pluginId: plugin.id,
          publishTier: 'space',
          name: plugin.name,
          description: plugin.description,
          icon: plugin.icon,
          permissions: plugin.permissions,
          libs,
          embedDomains,
          surfaces: plugin.surfaces,
          configSchema: parsedSchema,
          code,
          note: '专家模式修改',
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        version?: string
        manifest?: PluginManifest
        message?: string
      }
      if (!res.ok || !data.ok || !data.version || !data.manifest) {
        setErr(data.message || '保存失败')
        return
      }
      // Upgrade pinned install in this space so visitors immediately see the saved version.
      await fetch(`/api/studio/spaces/${encodeURIComponent(spaceId)}/deploy`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          pluginId: plugin.id,
          surface: 'page',
        }),
      }).catch(() => {})
      onSaved({ pluginId: plugin.id, version: data.version, code, manifest: data.manifest })
      setMsg(`已保存 v${data.version}`)
    } catch {
      setErr('网络异常，保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function publishToPublic() {
    if (publishing) return
    setPublishing(true)
    setMsg('')
    setErr('')
    try {
      const res = await fetch(`/api/plugins/${encodeURIComponent(plugin.id)}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ note: '从空间装扮页投稿' }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        version?: string
        status?: 'pending' | 'approved'
        message?: string
      }
      if (!res.ok || !data.ok) {
        setErr(data.message || '投稿失败')
        return
      }
      setMsg(
        data.status === 'approved'
          ? `已上架公共插件库 v${data.version}`
          : `已提交 v${data.version} 到公共插件库审核`,
      )
    } catch {
      setErr('网络异常，投稿失败')
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div className="hc-expert-inline">
      <div className="hc-expert-inline-head">
        <strong>源码编辑（修改即时在上方画布生效）</strong>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="hc-text-button"
            disabled={publishing || saving}
            onClick={() => void publishToPublic()}
          >
            {publishing ? '投稿中…' : '分享到公共库'}
          </button>
          <button type="button" className="hc-button hc-button-sm" disabled={saving} onClick={() => void saveCode()}>
            {saving ? '保存中…' : '保存代码'}
          </button>
        </div>
      </div>

      <textarea
        className="hc-textarea hc-code-editor"
        rows={12}
        spellCheck={false}
        value={code}
        onChange={(e) => {
          const next = e.target.value
          setCode(next)
          scheduleLivePreview(next, embedText, schemaText)
        }}
      />

      <div className="hc-layer-item-grid">
        <label className="hc-field">
          允许嵌入外链域名（如音乐 iframe）
          <input
            className="hc-input"
            placeholder={DEFAULT_EMBED_DOMAINS.slice(0, 2).join(', ')}
            value={embedText}
            onChange={(e) => {
              const next = e.target.value
              setEmbedText(next)
              scheduleLivePreview(code, next, schemaText)
            }}
          />
        </label>
        <div className="hc-field">
          <span>本地运行时库</span>
          {PLUGIN_LIB_IDS.map((libId) => (
            <label key={libId} className="hc-checkbox">
              <input
                type="checkbox"
                checked={libs.includes(libId)}
                onChange={(e) =>
                  setLibs((prev) =>
                    e.target.checked ? [...prev, libId] : prev.filter((x) => x !== libId),
                  )
                }
              />
              {PLUGIN_LIB_CATALOG[libId].name}
            </label>
          ))}
        </div>
      </div>

      <details>
        <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--hc-ink-2)' }}>
          高级：普通模式参数定义（configSchema JSON）
        </summary>
        <textarea
          className="hc-textarea hc-code-editor"
          style={{ marginTop: 6 }}
          rows={6}
          spellCheck={false}
          value={schemaText}
          onChange={(e) => {
            const next = e.target.value
            setSchemaText(next)
            try {
              JSON.parse(next)
              setSchemaErr('')
              scheduleLivePreview(code, embedText, next)
            } catch {
              setSchemaErr('JSON 格式暂不合法')
            }
          }}
        />
        {schemaErr ? <span className="hc-error">{schemaErr}</span> : null}
      </details>

      {msg ? <span className="hc-hint">{msg}</span> : null}
      {err ? <span className="hc-error">{err}</span> : null}
    </div>
  )
}

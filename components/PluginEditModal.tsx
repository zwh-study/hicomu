'use client'

import { useEffect, useState } from 'react'
import {
  DEFAULT_EMBED_DOMAINS,
  PLUGIN_LIB_CATALOG,
  PLUGIN_LIB_IDS,
  defaultConfigFromSchema,
  normalizeEmbedDomains,
  parseConfigSchema,
  type PluginSurfaceKind,
} from '@/lib/community-plugin-shared'
import type { PluginRenderMode } from '@/lib/plugin-runtime'
import type { PluginLibId } from '@/lib/types'
import CommunityPluginFrame from './CommunityPluginFrame'
import { SchemaForm } from './SchemaForm'

interface VersionSummary {
  version: string
  status: 'pending' | 'approved' | 'rejected'
  siteApproved?: boolean
  submittedAt: number
  reviewedAt: number | null
  note: string
}

interface ManagePayload {
  pluginId: string
  name: string
  description: string
  icon: string
  originSpaceId: string
  publishTier: 'private' | 'space' | 'site'
  surfaces: Array<{ type: string }>
  permissions: string[]
  libs: PluginLibId[]
  embedDomains: string[]
  configSchema: Record<string, unknown>
  versions: VersionSummary[]
  activeVersion: string
  publicVersion: string
  suggestedNextVersion: string
  hasPendingVersion: boolean
  code: string
  libSources: string[]
  isSiteAdmin: boolean
}

const SURFACE_OPTIONS: Array<{ key: PluginSurfaceKind; label: string }> = [
  { key: 'home-widget', label: '小部件' },
  { key: 'space-backdrop', label: '动态背景' },
  { key: 'space-overlay', label: '浮层彩蛋' },
  { key: 'page', label: '独立页面' },
]

function extractSurfaceKinds(surfaces: Array<{ type: string }>): PluginSurfaceKind[] {
  const out = new Set<PluginSurfaceKind>()
  for (const s of surfaces) {
    if (s.type === 'space-backdrop') out.add('space-backdrop')
    else if (s.type === 'space-overlay') out.add('space-overlay')
    else if (s.type === 'home-widget' || s.type === 'home-module') out.add('home-widget')
    else if (s.type === 'nav') out.add('page')
  }
  if (out.size === 0) out.add('home-widget')
  return [...out]
}

function defaultPreviewMode(kinds: PluginSurfaceKind[]): PluginRenderMode {
  if (kinds.includes('space-backdrop')) return 'backdrop'
  if (kinds.includes('home-widget')) return 'widget'
  return 'page'
}

function shortDate(ts: number): string {
  const d = new Date(ts)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function versionTag(v: VersionSummary, publicVersion: string): string {
  if (v.status === 'pending') return '待审核'
  if (v.status === 'rejected') return '已退回'
  if (publicVersion && v.version === publicVersion) return '当前公共版'
  if (v.siteApproved === false) return '仅原空间'
  return '已保存'
}

export function PluginEditModal({
  pluginId,
  onClose,
  onSaved,
}: {
  pluginId: string
  onClose: () => void
  onSaved: (summary: {
    pluginId: string
    name: string
    description: string
    version: string
    status: 'approved' | 'pending'
    siteApproved: boolean
  }) => void
}) {
  const [loading, setLoading] = useState(true)
  const [loadingVersion, setLoadingVersion] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [data, setData] = useState<ManagePayload | null>(null)

  const [selectedHistoryVer, setSelectedHistoryVer] = useState('')
  const [name, setName] = useState('')
  const [version, setVersion] = useState('')
  const [description, setDescription] = useState('')
  const [note, setNote] = useState('')
  const [surfaceKinds, setSurfaceKinds] = useState<PluginSurfaceKind[]>(['home-widget'])
  const [libs, setLibs] = useState<PluginLibId[]>([])
  const [embedText, setEmbedText] = useState('')
  const [code, setCode] = useState('')
  const [schemaText, setSchemaText] = useState('{\n  "type": "object",\n  "properties": {}\n}')
  const [schemaErr, setSchemaErr] = useState('')
  const [publishPublic, setPublishPublic] = useState(false)

  const [viewTab, setViewTab] = useState<'edit' | 'preview'>('edit')
  const [previewMode, setPreviewMode] = useState<PluginRenderMode>('widget')
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('dark')
  const [previewConfig, setPreviewConfig] = useState<Record<string, unknown>>({})

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [okMsg, setOkMsg] = useState('')

  useEffect(() => {
    let cancelled = false
    async function loadInitial() {
      setLoading(true)
      setLoadError('')
      try {
        const res = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/manage`)
        const payload = (await res.json().catch(() => null)) as
          | (ManagePayload & { message?: string })
          | null
        if (cancelled) return
        if (!res.ok || !payload || typeof payload.code !== 'string') {
          setLoadError(payload?.message || '无法加载插件信息')
          return
        }
        setData(payload)
        setSelectedHistoryVer(payload.activeVersion)
        setName(payload.name)
        setVersion(payload.suggestedNextVersion)
        setDescription(payload.description)
        const kinds = extractSurfaceKinds(payload.surfaces)
        setSurfaceKinds(kinds)
        setPreviewMode(defaultPreviewMode(kinds))
        setLibs(payload.libs)
        setEmbedText(payload.embedDomains.join(', '))
        setCode(payload.code)
        setSchemaText(
          JSON.stringify(payload.configSchema ?? { type: 'object', properties: {} }, null, 2),
        )
        setPreviewConfig(defaultConfigFromSchema(payload.configSchema))
        setPublishPublic(payload.publishTier === 'site' && payload.isSiteAdmin)
      } catch {
        if (!cancelled) setLoadError('网络异常，加载失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadInitial()
    return () => {
      cancelled = true
    }
  }, [pluginId])

  async function loadHistoricalVersion(ver: string) {
    setSelectedHistoryVer(ver)
    setLoadingVersion(true)
    setErr('')
    setOkMsg('')
    try {
      const res = await fetch(
        `/api/plugins/${encodeURIComponent(pluginId)}/manage?version=${encodeURIComponent(ver)}`,
      )
      const payload = (await res.json().catch(() => null)) as
        | (ManagePayload & { message?: string })
        | null
      if (!res.ok || !payload || typeof payload.code !== 'string') {
        setErr(payload?.message || '读取该版本失败')
        return
      }
      setCode(payload.code)
      setOkMsg(`已载入 v${ver} 的 HTML 代码，你可以基于此修改后保存为新版本`)
    } catch {
      setErr('网络异常，无法读取该版本')
    } finally {
      setLoadingVersion(false)
    }
  }

  async function handleRollback() {
    if (!selectedHistoryVer || busy) return
    setBusy(true)
    setErr('')
    setOkMsg('')
    try {
      const res = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/manage`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'rollback', targetVersion: selectedHistoryVer }),
      })
      const result = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        version?: string
        message?: string
      }
      if (!res.ok || !result.ok || !result.version) {
        setErr(result.message || '恢复版本失败')
        return
      }
      onSaved({
        pluginId,
        name,
        description,
        version: result.version,
        status: 'approved',
        siteApproved: false,
      })
      onClose()
    } catch {
      setErr('网络异常，恢复失败')
    } finally {
      setBusy(false)
    }
  }

  function toggleSurface(key: PluginSurfaceKind) {
    setSurfaceKinds((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev
        return prev.filter((k) => k !== key)
      }
      return [...prev, key]
    })
  }

  async function handleSave() {
    if (busy || !data) return
    setErr('')
    setOkMsg('')

    let parsedSchema = data.configSchema
    try {
      parsedSchema = parseConfigSchema(JSON.parse(schemaText)) as unknown as Record<string, unknown>
      setSchemaErr('')
    } catch {
      setSchemaErr('参数配置 Schema 不是合法 JSON')
      setErr('请修正 configSchema JSON 格式后再保存')
      return
    }

    const embedDomains = normalizeEmbedDomains(embedText.split(/[\s,，]+/).filter(Boolean))
    setBusy(true)
    try {
      const res = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/manage`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          description,
          version: version.trim() || undefined,
          surfaceKinds,
          libs,
          embedDomains,
          configSchema: parsedSchema,
          code,
          note: note.trim() || undefined,
          publishPublic,
        }),
      })
      const result = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        version?: string
        status?: 'approved' | 'pending'
        siteApproved?: boolean
        message?: string
      }
      if (!res.ok || !result.ok || !result.version) {
        setErr(result.message || '保存失败')
        return
      }
      onSaved({
        pluginId,
        name: name.trim(),
        description: description.trim(),
        version: result.version,
        status: result.status ?? 'approved',
        siteApproved: result.siteApproved === true,
      })
      onClose()
    } catch {
      setErr('网络异常，保存失败')
    } finally {
      setBusy(false)
    }
  }

  let liveSchema: Record<string, unknown> = data?.configSchema ?? { type: 'object', properties: {} }
  try {
    liveSchema = parseConfigSchema(JSON.parse(schemaText)) as unknown as Record<string, unknown>
  } catch {
    // Keep previous valid schema for live preview while typing.
  }

  const parsedEmbeds = normalizeEmbedDomains(embedText.split(/[\s,，]+/).filter(Boolean))

  return (
    <div
      className="hc-plib-modal-mask"
      role="dialog"
      aria-modal="true"
      aria-label="编辑插件"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="hc-card hc-plib-modal hc-pedit-modal">
        <div className="hc-plib-modal-head">
          <div>
            <strong>{data ? `编辑「${data.name}」` : '加载插件编辑器…'}</strong>
            {data ? (
              <span className="hc-hint" style={{ marginLeft: 8 }}>
                {data.pluginId}
              </span>
            ) : null}
          </div>
          <div className="hc-plib-modal-controls">
            {data ? (
              <div className="hc-mode-switch" role="tablist" aria-label="编辑或预览">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewTab === 'edit'}
                  className={`hc-mode-switch-btn${viewTab === 'edit' ? ' hc-mode-switch-btn-active' : ''}`}
                  onClick={() => setViewTab('edit')}
                >
                  编辑详情与源码
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewTab === 'preview'}
                  className={`hc-mode-switch-btn${viewTab === 'preview' ? ' hc-mode-switch-btn-active' : ''}`}
                  onClick={() => {
                    setPreviewConfig(defaultConfigFromSchema(liveSchema))
                    setViewTab('preview')
                  }}
                >
                  实时预览
                </button>
              </div>
            ) : null}
            <button type="button" className="hc-text-button" disabled={busy} onClick={onClose}>
              关闭 ✕
            </button>
          </div>
        </div>

        {loading ? (
          <p className="hc-hint" style={{ padding: '32px 0', textAlign: 'center' }}>
            正在载入插件详情与版本历史…
          </p>
        ) : loadError ? (
          <p className="hc-form-error" role="alert">
            {loadError}
          </p>
        ) : data ? (
          <>
            {viewTab === 'edit' ? (
              <div className="hc-pedit-body">
                {/* Version switcher & rollback */}
                <div className="hc-pedit-verbar">
                  <label className="hc-field" style={{ flex: 1, margin: 0 }}>
                    历史版本（选择可切换加载源码）
                    <select
                      className="hc-input"
                      disabled={loadingVersion || busy}
                      value={selectedHistoryVer}
                      onChange={(e) => void loadHistoricalVersion(e.target.value)}
                    >
                      {data.versions.map((v) => (
                        <option key={v.version} value={v.version}>
                          v{v.version} · {versionTag(v, data.publicVersion)} · {shortDate(v.submittedAt)}
                          {v.note ? ` · ${v.note}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedHistoryVer && selectedHistoryVer !== data.versions[0]?.version ? (
                    <button
                      type="button"
                      className="hc-text-button"
                      disabled={busy || loadingVersion}
                      onClick={() => void handleRollback()}
                      style={{ alignSelf: 'flex-end', marginBottom: 4 }}
                    >
                      一键恢复为 v{selectedHistoryVer}
                    </button>
                  ) : null}
                </div>

                <div className="hc-layer-item-grid">
                  <label className="hc-field">
                    插件名称
                    <input
                      className="hc-input"
                      value={name}
                      maxLength={40}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label className="hc-field">
                    新版本号（如 1.0.0）
                    <input
                      className="hc-input"
                      value={version}
                      placeholder={data.suggestedNextVersion}
                      onChange={(e) => setVersion(e.target.value)}
                    />
                  </label>
                </div>

                <label className="hc-field">
                  插件描述
                  <input
                    className="hc-input"
                    value={description}
                    maxLength={140}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>

                <div className="hc-pedit-surfaces">
                  <span className="hc-hint" style={{ fontSize: 12 }}>
                    支持形态
                  </span>
                  <div className="hc-pedit-checks">
                    {SURFACE_OPTIONS.map((opt) => (
                      <label key={opt.key} className="hc-checkbox">
                        <input
                          type="checkbox"
                          checked={surfaceKinds.includes(opt.key)}
                          onChange={() => toggleSurface(opt.key)}
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                </div>

                <label className="hc-field">
                  HTML / CSS / JS 源码
                  <textarea
                    className="hc-textarea hc-code-editor"
                    rows={14}
                    spellCheck={false}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>

                <div className="hc-layer-item-grid">
                  <label className="hc-field">
                    版本说明（可选）
                    <input
                      className="hc-input"
                      placeholder="例如：优化浅色模式配色与动画帧率"
                      value={note}
                      maxLength={200}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                  <label className="hc-field">
                    允许嵌入外链域名（逗号分隔）
                    <input
                      className="hc-input"
                      placeholder={DEFAULT_EMBED_DOMAINS.slice(0, 2).join(', ')}
                      value={embedText}
                      onChange={(e) => setEmbedText(e.target.value)}
                    />
                  </label>
                </div>

                <details className="hc-pedit-advanced">
                  <summary>高级选项：内置库与普通模式参数配置（configSchema）</summary>
                  <div className="hc-pedit-advanced-body">
                    <div className="hc-pedit-checks">
                      {PLUGIN_LIB_IDS.map((libId) => (
                        <label key={libId} className="hc-checkbox">
                          <input
                            type="checkbox"
                            checked={libs.includes(libId)}
                            onChange={(e) =>
                              setLibs((prev) =>
                                e.target.checked
                                  ? [...prev, libId]
                                  : prev.filter((item) => item !== libId),
                              )
                            }
                          />
                          {PLUGIN_LIB_CATALOG[libId].name}
                        </label>
                      ))}
                    </div>
                    <label className="hc-field">
                      configSchema (JSON)
                      <textarea
                        className="hc-textarea hc-code-editor"
                        rows={6}
                        spellCheck={false}
                        value={schemaText}
                        onChange={(e) => {
                          setSchemaText(e.target.value)
                          try {
                            JSON.parse(e.target.value)
                            setSchemaErr('')
                          } catch {
                            setSchemaErr('JSON 格式不合法')
                          }
                        }}
                      />
                    </label>
                    {schemaErr ? <p className="hc-form-error">{schemaErr}</p> : null}
                  </div>
                </details>
              </div>
            ) : (
              <div className="hc-pedit-body">
                <div className="hc-plib-filter-row">
                  <div className="hc-mode-switch" role="group" aria-label="预览画幅">
                    <button
                      type="button"
                      className={`hc-mode-switch-btn${previewMode === 'widget' ? ' hc-mode-switch-btn-active' : ''}`}
                      onClick={() => setPreviewMode('widget')}
                    >
                      小部件
                    </button>
                    <button
                      type="button"
                      className={`hc-mode-switch-btn${previewMode === 'backdrop' ? ' hc-mode-switch-btn-active' : ''}`}
                      onClick={() => setPreviewMode('backdrop')}
                    >
                      背景层
                    </button>
                    <button
                      type="button"
                      className={`hc-mode-switch-btn${previewMode === 'page' ? ' hc-mode-switch-btn-active' : ''}`}
                      onClick={() => setPreviewMode('page')}
                    >
                      全页
                    </button>
                  </div>
                  <div className="hc-mode-switch" role="group" aria-label="预览明暗">
                    <button
                      type="button"
                      className={`hc-mode-switch-btn${previewTheme === 'light' ? ' hc-mode-switch-btn-active' : ''}`}
                      onClick={() => setPreviewTheme('light')}
                    >
                      浅色
                    </button>
                    <button
                      type="button"
                      className={`hc-mode-switch-btn${previewTheme === 'dark' ? ' hc-mode-switch-btn-active' : ''}`}
                      onClick={() => setPreviewTheme('dark')}
                    >
                      深色
                    </button>
                  </div>
                </div>

                <div
                  className={`hc-plib-stage hc-plib-stage-${previewTheme} hc-plib-stage-${previewMode}`}
                >
                  <CommunityPluginFrame
                    html={code}
                    title={name || data.name}
                    allowApi={false}
                    mode={previewMode}
                    libSources={data.libSources}
                    embedDomains={parsedEmbeds}
                    instanceConfig={previewConfig}
                    hostTheme={previewTheme}
                    className={previewMode === 'page' ? 'hc-plib-page-frame' : undefined}
                  />
                  {previewMode === 'backdrop' ? (
                    <div className="hc-plib-stage-mock-card" aria-hidden="true">
                      <div className="hc-plib-mock-line hc-plib-mock-title" />
                      <div className="hc-plib-mock-line" />
                      <div className="hc-plib-mock-line hc-plib-mock-short" />
                    </div>
                  ) : null}
                </div>

                {liveSchema &&
                typeof liveSchema === 'object' &&
                'properties' in liveSchema &&
                Object.keys((liveSchema.properties as Record<string, unknown>) ?? {}).length > 0 ? (
                  <div className="hc-plib-modal-schema">
                    <span className="hc-hint" style={{ fontSize: 12 }}>
                      参数预览（实时生效）
                    </span>
                    <SchemaForm
                      schema={liveSchema}
                      value={previewConfig}
                      onChange={setPreviewConfig}
                      emptyHint=""
                    />
                  </div>
                ) : null}
              </div>
            )}

            {err ? (
              <p className="hc-form-error" role="alert" style={{ margin: 0 }}>
                {err}
              </p>
            ) : null}
            {okMsg ? (
              <p className="hc-hint" role="status" style={{ margin: 0, color: 'var(--hc-primary-ink)' }}>
                {okMsg}
              </p>
            ) : null}

            <div className="hc-plib-modal-foot">
              <label className="hc-checkbox" style={{ margin: 0 }}>
                <input
                  type="checkbox"
                  checked={publishPublic}
                  disabled={!data.isSiteAdmin && data.hasPendingVersion}
                  onChange={(e) => setPublishPublic(e.target.checked)}
                />
                {data.isSiteAdmin
                  ? '保存并同步更新公共插件库版本'
                  : data.hasPendingVersion
                    ? '已有版本待审核（仅保存至原空间）'
                    : '同时提交此版本到公共插件库审核'}
              </label>

              <div className="hc-plib-actions">
                <button type="button" className="hc-text-button" disabled={busy} onClick={onClose}>
                  取消
                </button>
                <button
                  type="button"
                  className="hc-button"
                  disabled={busy || loadingVersion}
                  onClick={() => void handleSave()}
                >
                  {busy ? '保存中…' : `保存为 v${version.trim() || data.suggestedNextVersion}`}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}

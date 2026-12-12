'use client'

import { useEffect, useState } from 'react'
import {
  COMMUNITY_PLUGIN_PERMISSIONS,
  DEFAULT_EMBED_DOMAINS,
  PLUGIN_LIB_CATALOG,
  PLUGIN_LIB_IDS,
  PLUGIN_PERMISSION_LABELS,
  defaultConfigFromSchema,
  normalizeEmbedDomains,
  parseConfigSchema,
  type PluginSurfaceKind,
} from '@/lib/community-plugin-shared'
import type { PluginRenderMode } from '@/lib/plugin-runtime'
import type { Permission, PluginLibId } from '@/lib/types'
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

export interface CreateSpaceOption {
  id: string
  name: string
  kind: 'home' | 'community' | 'explore'
}

const SURFACE_OPTIONS: Array<{ key: PluginSurfaceKind; label: string }> = [
  { key: 'home-widget', label: '小部件' },
  { key: 'space-backdrop', label: '动态背景' },
  { key: 'space-overlay', label: '浮层彩蛋' },
  { key: 'page', label: '独立页面' },
  { key: 'shell-dock', label: '全局挂件' },
  { key: 'shell-tab', label: '全局导航' },
  { key: 'chat-tool', label: '聊天工具' },
  { key: 'content-addon', label: '内容附加' },
]

const SPACE_KIND_LABELS: Record<string, string> = {
  home: '家',
  community: '社区',
  explore: '探索页',
}

const STARTER_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body {
      padding: 16px;
      color: var(--hc-text, #141820);
      font-family: system-ui, -apple-system, sans-serif;
    }
    .box {
      padding: 16px 18px;
      border-radius: var(--hc-radius, 14px);
      background: var(--hc-surface, rgba(255,255,255,0.85));
      border: 1px solid var(--hc-border, rgba(128,128,128,0.2));
    }
    h3 { margin: 0 0 6px; font-size: 16px; }
    p { margin: 0; font-size: 13px; color: var(--hc-ink-2, #64748b); }
  </style>
</head>
<body>
  <div class="box">
    <h3 id="title">你好，HiComu</h3>
    <p id="subtitle">在源码中自由编辑 HTML / CSS / JS，点击顶部「实时预览」即可查看效果。</p>
  </div>
  <script>
    function apply(cfg) {
      if (cfg && cfg.title) document.getElementById('title').textContent = cfg.title;
      if (cfg && cfg.subtitle) document.getElementById('subtitle').textContent = cfg.subtitle;
    }
    if (window.hic && window.hic.config) {
      window.hic.config.get().then(apply);
      window.hic.config.onChange(apply);
    }
  </script>
</body>
</html>`

const STARTER_SCHEMA = JSON.stringify(
  {
    type: 'object',
    properties: {
      title: { type: 'string', label: '标题', default: '你好，HiComu' },
      subtitle: { type: 'string', label: '副标题', default: '一个简洁的自定义小部件' },
    },
  },
  null,
  2,
)

function extractSurfaceKinds(surfaces: Array<{ type: string }>): PluginSurfaceKind[] {
  const out = new Set<PluginSurfaceKind>()
  for (const s of surfaces) {
    if (s.type === 'space-backdrop') out.add('space-backdrop')
    else if (s.type === 'space-overlay') out.add('space-overlay')
    else if (s.type === 'home-widget' || s.type === 'home-module') out.add('home-widget')
    else if (s.type === 'nav') out.add('page')
    else if (s.type === 'shell-dock') out.add('shell-dock')
    else if (s.type === 'shell-tab') out.add('shell-tab')
    else if (s.type === 'chat-tool') out.add('chat-tool')
    else if (s.type === 'content-addon') out.add('content-addon')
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

/**
 * Unified create / edit modal for plugins in the Public Plugin Library.
 * Replaces the legacy `/me/plugins` form with one cohesive workflow:
 *   - `pluginId === null`: create a brand-new plugin into a chosen space (optionally submit/publish to public library)
 *   - `pluginId: string`: switch & load historical versions, rollback, edit metadata/version/HTML, and preview live
 */
export function PluginEditModal({
  pluginId,
  spaces = [],
  defaultSpaceId = '',
  isSiteAdmin = false,
  onClose,
  onSaved,
}: {
  pluginId: string | null
  spaces?: CreateSpaceOption[]
  defaultSpaceId?: string
  isSiteAdmin?: boolean
  onClose: () => void
  onSaved: (summary: {
    isNew: boolean
    pluginId: string
    name: string
    description: string
    version: string
    surfaces: PluginSurfaceKind[]
    originSpaceId: string
    status: 'approved' | 'pending'
    siteApproved: boolean
  }) => void
}) {
  const isCreate = pluginId === null

  const [loading, setLoading] = useState(!isCreate)
  const [loadingVersion, setLoadingVersion] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [data, setData] = useState<ManagePayload | null>(null)

  const [originSpaceId, setOriginSpaceId] = useState(defaultSpaceId || spaces[0]?.id || '')
  const [selectedHistoryVer, setSelectedHistoryVer] = useState('')
  const [name, setName] = useState('')
  const [version, setVersion] = useState(isCreate ? '0.1.0' : '')
  const [description, setDescription] = useState('')
  const [note, setNote] = useState('')
  const [surfaceKinds, setSurfaceKinds] = useState<PluginSurfaceKind[]>(['home-widget'])
  const [permissions, setPermissions] = useState<Permission[]>([])
  const [libs, setLibs] = useState<PluginLibId[]>([])
  const [embedText, setEmbedText] = useState('')
  const [code, setCode] = useState(isCreate ? STARTER_HTML : '')
  const [schemaText, setSchemaText] = useState(
    isCreate ? STARTER_SCHEMA : '{\n  "type": "object",\n  "properties": {}\n}',
  )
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, onClose])

  useEffect(() => {
    if (!pluginId) {
      setLoading(false)
      return
    }
    const targetId = pluginId
    let cancelled = false
    async function loadInitial() {
      setLoading(true)
      setLoadError('')
      try {
        const res = await fetch(`/api/plugins/${encodeURIComponent(targetId)}/manage`)
        const payload = (await res.json().catch(() => null)) as
          | (ManagePayload & { message?: string })
          | null
        if (cancelled) return
        if (!res.ok || !payload || typeof payload.code !== 'string') {
          setLoadError(payload?.message || '无法加载插件信息')
          return
        }
        setData(payload)
        setOriginSpaceId(payload.originSpaceId)
        setSelectedHistoryVer(payload.activeVersion)
        setName(payload.name)
        setVersion(payload.suggestedNextVersion)
        setDescription(payload.description)
        const kinds = extractSurfaceKinds(payload.surfaces)
        setSurfaceKinds(kinds)
        setPreviewMode(defaultPreviewMode(kinds))
        setPermissions(
          Array.isArray(payload.permissions)
            ? payload.permissions.filter((p): p is Permission =>
                COMMUNITY_PLUGIN_PERMISSIONS.includes(p as Permission),
              )
            : [],
        )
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
    if (!pluginId) return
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
    if (!pluginId || !selectedHistoryVer || busy) return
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
        isNew: false,
        pluginId,
        name,
        description,
        version: result.version,
        surfaces: surfaceKinds,
        originSpaceId: data?.originSpaceId ?? originSpaceId,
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
    if (busy) return
    if (!name.trim()) {
      setErr('请填写插件名称')
      return
    }
    if (!code.trim()) {
      setErr('HTML 源码不能为空')
      return
    }
    setErr('')
    setOkMsg('')

    let parsedSchema: Record<string, unknown> = data?.configSchema ?? {
      type: 'object',
      properties: {},
    }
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
      if (isCreate) {
        if (!originSpaceId) {
          setErr('请选择插件归属空间')
          return
        }
        const createRes = await fetch('/api/studio/plugins', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            spaceId: originSpaceId,
            publishTier: 'space',
            name: name.trim(),
            description: description.trim() || name.trim(),
            version: version.trim() || undefined,
            surfaceKinds,
            permissions,
            libs,
            embedDomains,
            configSchema: parsedSchema,
            code,
            note: note.trim() || '新建插件',
          }),
        })
        const created = (await createRes.json().catch(() => ({}))) as {
          ok?: boolean
          pluginId?: string
          version?: string
          message?: string
        }
        if (!createRes.ok || !created.ok || !created.pluginId || !created.version) {
          setErr(created.message || '创建失败')
          return
        }

        // Install in origin space so it's immediately ready to place.
        await fetch(`/api/studio/spaces/${encodeURIComponent(originSpaceId)}/deploy`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pluginId: created.pluginId, surface: 'page' }),
        }).catch(() => {})

        let finalVersion = created.version
        let finalStatus: 'approved' | 'pending' = 'approved'
        let finalSiteApproved = false

        if (publishPublic) {
          const pubRes = await fetch(
            `/api/plugins/${encodeURIComponent(created.pluginId)}/publish`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                note: note.trim() || undefined,
                autoApprove: isSiteAdmin,
              }),
            },
          )
          const pubData = (await pubRes.json().catch(() => ({}))) as {
            ok?: boolean
            version?: string
            status?: 'approved' | 'pending'
          }
          if (pubRes.ok && pubData.ok && pubData.version) {
            finalVersion = pubData.version
            finalStatus = pubData.status ?? 'pending'
            finalSiteApproved = pubData.status === 'approved'
          }
        }

        onSaved({
          isNew: true,
          pluginId: created.pluginId,
          name: name.trim(),
          description: description.trim() || name.trim(),
          version: finalVersion,
          surfaces: surfaceKinds,
          originSpaceId,
          status: finalStatus,
          siteApproved: finalSiteApproved,
        })
        onClose()
        return
      }

      if (!data || !pluginId) return
      const res = await fetch(`/api/plugins/${encodeURIComponent(pluginId)}/manage`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || name.trim(),
          version: version.trim() || undefined,
          surfaceKinds,
          permissions,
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
        isNew: false,
        pluginId,
        name: name.trim(),
        description: description.trim() || name.trim(),
        version: result.version,
        surfaces: surfaceKinds,
        originSpaceId: data.originSpaceId,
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
  const effectiveAdmin = isCreate ? isSiteAdmin : Boolean(data?.isSiteAdmin)
  const ready = isCreate || Boolean(data)

  return (
    <div
      className="hc-plib-modal-mask"
      role="dialog"
      aria-modal="true"
      aria-label={isCreate ? '新建插件' : '编辑插件'}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="hc-card hc-plib-modal hc-pedit-modal">
        <div className="hc-plib-modal-head">
          <div>
            <strong>{isCreate ? '新建插件' : data ? `编辑「${data.name}」` : '加载插件编辑器…'}</strong>
            {data ? (
              <span className="hc-hint" style={{ marginLeft: 8 }}>
                {data.pluginId}
              </span>
            ) : null}
          </div>
          <div className="hc-plib-modal-controls">
            {ready ? (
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
                    setPreviewMode(defaultPreviewMode(surfaceKinds))
                    setViewTab('preview')
                  }}
                >
                  实时预览
                </button>
              </div>
            ) : null}
            {ready && !isCreate && data ? (
              <button
                type="button"
                className="hc-text-button"
                onClick={() => {
                  onClose()
                  window.dispatchEvent(
                    new CustomEvent('hicomu:open-creator', {
                      detail: { pluginId: data.pluginId, pluginName: data.name },
                    }),
                  )
                }}
              >
                ✦ AI 协助修改
              </button>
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
        ) : ready ? (
          <>
            {viewTab === 'edit' ? (
              <div className="hc-pedit-body">
                {isCreate ? (
                  spaces.length > 0 ? (
                    <label className="hc-field">
                      归属空间（创建后立即可在该空间使用）
                      <select
                        className="hc-input"
                        value={originSpaceId}
                        onChange={(e) => setOriginSpaceId(e.target.value)}
                      >
                        {spaces.map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.name}（{SPACE_KIND_LABELS[sp.kind] ?? sp.kind}）
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null
                ) : data ? (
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
                ) : null}

                <div className="hc-layer-item-grid">
                  <label className="hc-field">
                    插件名称
                    <input
                      className="hc-input"
                      placeholder="例如：极光星空、番茄钟"
                      value={name}
                      maxLength={40}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label className="hc-field">
                    {isCreate ? '初始版本号（如 0.1.0）' : '新版本号（如 1.0.0）'}
                    <input
                      className="hc-input"
                      value={version}
                      placeholder={isCreate ? '0.1.0' : data?.suggestedNextVersion ?? '0.1.1'}
                      onChange={(e) => setVersion(e.target.value)}
                    />
                  </label>
                </div>

                <label className="hc-field">
                  插件描述
                  <input
                    className="hc-input"
                    placeholder="一句话介绍这个插件的效果或用途"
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

                <div className="hc-pedit-surfaces">
                  <span className="hc-hint" style={{ fontSize: 12 }}>
                    插件权限
                  </span>
                  <div className="hc-pedit-checks">
                    {COMMUNITY_PLUGIN_PERMISSIONS.map((perm) => (
                      <label key={perm} className="hc-checkbox">
                        <input
                          type="checkbox"
                          checked={permissions.includes(perm)}
                          onChange={() =>
                            setPermissions((prev) =>
                              prev.includes(perm)
                                ? prev.filter((item) => item !== perm)
                                : [...prev, perm],
                            )
                          }
                        />
                        {PLUGIN_PERMISSION_LABELS[perm]}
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
                      placeholder="例如：支持浅色与深色自动切换"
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
                    title={name || data?.name || '插件预览'}
                    allowApi={false}
                    mode={previewMode}
                    libSources={data?.libSources ?? []}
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
                  disabled={!effectiveAdmin && Boolean(data?.hasPendingVersion)}
                  onChange={(e) => setPublishPublic(e.target.checked)}
                />
                {effectiveAdmin
                  ? isCreate
                    ? '创建并直接上架公共插件库'
                    : '保存并同步更新公共插件库版本'
                  : data?.hasPendingVersion
                    ? '已有版本待审核（仅保存至原空间）'
                    : isCreate
                      ? '创建后同时提交到公共插件库审核'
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
                  {busy
                    ? '保存中…'
                    : isCreate
                      ? `创建 v${version.trim() || '0.1.0'}`
                      : `保存为 v${version.trim() || data?.suggestedNextVersion || '0.1.1'}`}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}

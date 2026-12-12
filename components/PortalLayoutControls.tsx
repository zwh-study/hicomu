'use client'

import { useEffect, useRef, useState } from 'react'
import type { SpaceAgentLayoutProposal } from '@/lib/ai-space-agent'
import { moduleHasEntry, portalLegacySnapshot, portalPublication, publishedPortalView } from '@/lib/portal-layout'
import { buildPortalLayouts, type HomeLayoutPreset } from '@/lib/portal-layout-presets'
import { applyStudioModuleAction, appendStudioPlacement, buildStudioFallback } from '@/lib/portal-studio-modules'
import type { PortalConfig, PortalContentAlign, PortalDevice, PortalLayouts, PortalPublication } from '@/lib/types'
import { PortalGrid, type PortalGridProps } from './PortalGrid'
import { PortalGridEditor } from './PortalGridEditor'
import { PortalModuleView } from './PortalModules'
import { PortalStudioDialog } from './PortalStudioDialog'

type Props = Omit<PortalGridProps, 'layouts' | 'device' | 'renderControls'> & {
  portal: PortalConfig
  contentAlign?: PortalContentAlign
  onChangeContentAlign?: (align: PortalContentAlign) => void
  busy: boolean
  onSave: (layouts: PortalLayouts) => Promise<boolean>
  onPublish: (target: PortalPublication) => Promise<boolean>
  onRegisterPlacer?: (placer: ((id: string) => void) | null) => void
  onDuplicate: (id: string) => string | null
  onOpenSettings: (id: string) => void
  onRemove: (id: string) => void
  onUndo?: () => void
  proposal: SpaceAgentLayoutProposal | null
  onProposalDecision: (confirm: boolean) => void
}

export function PortalLayoutControls({ portal, contentAlign = 'top', onChangeContentAlign, busy, onSave, onPublish, onRegisterPlacer, onDuplicate, onOpenSettings,
  onRemove, onUndo, proposal, onProposalDecision, ...view }: Props) {
  const [device, setDevice] = useState<PortalDevice>('desktop')
  const [preset, setPreset] = useState<HomeLayoutPreset | null>(null)
  const [focus, setFocus] = useState('')
  const [entries, setEntries] = useState<string[]>([])
  const [draft, setDraft] = useState<PortalLayouts | null>(null)
  const [failedDraft, setFailedDraft] = useState<PortalLayouts | null>(null)
  const [publishPreview, setPublishPreview] = useState<PortalPublication | null>(null)
  const [removeId, setRemoveId] = useState<string | null>(null)
  const saved = portal.layouts
  const layout = draft ?? saved ?? buildStudioFallback(view.modules.map((m) => m.id))
  const currentPublication = portalPublication(portal)
  const legacy = portalLegacySnapshot(portal)
  const extraBentoIds = preset === 'bento'
    ? view.modules
        .filter((module) => module.id !== focus && !entries.includes(module.id) && !moduleHasEntry(module))
        .map((module) => module.id)
    : undefined
  const presetPreview = preset ? buildPortalLayouts({
    preset,
    modules: view.modules.map(({ plugin, ...module }) => ({ ...module, pluginId: plugin.id })),
    focalModuleId: focus || undefined,
    entryModuleIds: entries,
    extraModuleIds: extraBentoIds,
  }) : null
  const centered = contentAlign === 'center'
  const effectiveCentered = centered || preset === 'bento'
  const frameClass = device === 'mobile'
    ? 'hc-portal-mobile-preview'
    : effectiveCentered
      ? 'hc-portal-centered-preview'
      : undefined
  const isPreview = Boolean(preset || publishPreview)
  const deviceRef = useRef(device)
  const layoutRef = useRef(layout)
  const draftRef = useRef(draft)
  const onSaveRef = useRef(onSave)
  const registerPlacerRef = useRef(onRegisterPlacer)
  deviceRef.current = device
  layoutRef.current = layout
  draftRef.current = draft
  onSaveRef.current = onSave
  registerPlacerRef.current = onRegisterPlacer

  function openPreset(next: HomeLayoutPreset) {
    setPreset(next)
    if (next === 'bento') {
      const defaultFocus = focus || view.modules.find((m) => m.mode === 'header')?.id || view.modules[0]?.id || ''
      if (!focus && defaultFocus) setFocus(defaultFocus)
      if (entries.length === 0) {
        const autoEntries = view.modules
          .filter((m) => m.id !== defaultFocus && moduleHasEntry(m))
          .slice(0, 4)
          .map((m) => m.id)
        if (autoEntries.length > 0) setEntries(autoEntries)
      }
    }
  }

  function place(id: string, side: PortalDevice) {
    setPreset(null)
    setPublishPreview(null)
    setDraft((previous) => appendStudioPlacement(previous ?? layoutRef.current, side, id))
  }

  useEffect(() => {
    registerPlacerRef.current?.((id) => place(id, deviceRef.current))
    return () => registerPlacerRef.current?.(null)
  }, [])

  useEffect(() => {
    if (!draft || busy || isPreview || proposal || draft === failedDraft) return
    const target = draft
    const timer = window.setTimeout(() => {
      void (async () => {
        const ok = await onSaveRef.current(target)
        if (ok) {
          setFailedDraft(null)
          if (draftRef.current === target) setDraft(null)
        } else if (draftRef.current === target) {
          setFailedDraft(target)
        }
      })()
    }, 450)
    return () => window.clearTimeout(timer)
  }, [draft, busy, isPreview, proposal, failedDraft])

  function remove(id: string) {
    setRemoveId(null)
    onRemove(id)
    setDraft((previous) => previous
      ? applyStudioModuleAction({ modules: portal.modules, layouts: previous }, { type: 'remove', id }).layouts ?? null
      : null)
  }

  if (proposal) {
    const side = proposal.targetDevice
    const previous = proposal.expected.layouts?.[side] ?? []
    const next = proposal.layouts[side]
    const changed = view.modules.filter((module) => {
      const index = previous.findIndex((placement) => placement.moduleId === module.id)
      const nextIndex = next.findIndex((placement) => placement.moduleId === module.id)
      return index !== nextIndex || JSON.stringify(previous[index]) !== JSON.stringify(next[nextIndex])
    })
    return <section aria-label="Agent 布局提案">
      <h2 className="hc-section-title">{side === 'desktop' ? '桌面' : '手机'}布局提案</h2>
      <p className="hc-hint">{changed.length ? `涉及：${changed.map((module) => module.title ?? module.plugin.name).join('、')}` : '没有可见模块发生变化'} · 另一端保持不变</p>
      {draft && <p className="hc-hint">本地微调草稿仍保留。应用提案不会把它写入首页；继续编辑前可先取消旧草稿。</p>}
      <div className="hc-portal-layout-toolbar">
        <button type="button" className="hc-button" disabled={busy || Boolean(draft)} onClick={() => onProposalDecision(true)}>确认应用提案</button>
        <button type="button" className="hc-text-button" disabled={busy} onClick={() => onProposalDecision(false)}>放弃提案</button>
      </div>
      {next.length ? <div className={side === 'mobile' ? 'hc-portal-mobile-preview' : undefined}>
        <PortalGrid {...view} layouts={proposal.layouts} device={side} />
      </div> : <p className="hc-hint">本端首页将不显示模块。</p>}
    </section>
  }

  const removeModule = removeId ? view.modules.find((module) => module.id === removeId) : undefined
  return (
    <section className="hc-portal-layout-controls" aria-label="双端布局">
      <div className="hc-portal-layout-toolbar hc-portal-main-toolbar">
        <div className="hc-portal-toolbar-group">
          <div className="hc-mode-switch" role="group" aria-label="预览设备">
            <button type="button" className={`hc-mode-switch-btn${device === 'desktop' ? ' hc-mode-switch-btn-active' : ''}`} aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>桌面</button>
            <button type="button" className={`hc-mode-switch-btn${device === 'mobile' ? ' hc-mode-switch-btn-active' : ''}`} aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}>手机</button>
          </div>
          <span className="hc-portal-toolbar-sep" aria-hidden="true" />
          <span className="hc-portal-toolbar-status">
            访客当前看到：{currentPublication === 'legacy' ? '旧排布' : '双端布局'}
            {draft && draft === failedDraft ? (
              <span className="hc-portal-toolbar-status-dirty"> · 自动保存失败</span>
            ) : null}
          </span>
        </div>
        <div className="hc-portal-toolbar-group hc-portal-toolbar-end">
          {!isPreview && draft && draft === failedDraft && (
            <button type="button" className="hc-portal-action" disabled={busy} onClick={() => { setDraft(null); setFailedDraft(null) }}>取消微调</button>
          )}
          {!isPreview && !draft && onUndo && <button type="button" className="hc-portal-action" disabled={busy} onClick={onUndo}>撤销布局变更</button>}
          {!isPreview && saved && <button type="button" className="hc-portal-action" disabled={busy} onClick={() => setPublishPreview(currentPublication === 'grid' ? 'legacy' : 'grid')}>
            {currentPublication === 'grid' ? '恢复旧排布' : '发布双端布局'}
          </button>}
          {!isPreview && (!saved || draft === failedDraft) && <button type="button" className="hc-button hc-button-sm" disabled={busy || (!saved && !view.modules.length)} onClick={async () => {
            setFailedDraft(null)
            if (await onSave(layout)) setDraft(null)
            else if (draft) setFailedDraft(draft)
          }}>{saved ? '重试保存' : '发布此布局'}</button>}
        </div>
      </div>

      <div className="hc-portal-sub-controls">
        {!publishPreview && <div className="hc-portal-layout-toolbar">
          <strong className="hc-portal-toolbar-status">快速开始</strong>
          <button type="button" className={`hc-portal-action hc-portal-preset-btn${preset === 'bento' ? ' hc-portal-action-primary' : ''}`} disabled={busy || Boolean(draft)} aria-pressed={preset === 'bento'} onClick={() => openPreset('bento')}>
            <span className="hc-portal-preset-icon" aria-hidden="true">
              <svg width="16" height="12" viewBox="0 0 16 12" fill="none">
                <rect x="0.5" y="0.5" width="6.5" height="6.5" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
                <rect x="8.8" y="0.5" width="2.8" height="2.6" rx="0.8" stroke="currentColor" strokeWidth="1.1" />
                <rect x="12.7" y="0.5" width="2.8" height="2.6" rx="0.8" stroke="currentColor" strokeWidth="1.1" />
                <rect x="8.8" y="4.4" width="2.8" height="2.6" rx="0.8" stroke="currentColor" strokeWidth="1.1" />
                <rect x="12.7" y="4.4" width="2.8" height="2.6" rx="0.8" stroke="currentColor" strokeWidth="1.1" />
                <rect x="0.5" y="8.8" width="6.5" height="2.7" rx="0.9" stroke="currentColor" strokeWidth="1.1" />
                <rect x="8.8" y="8.8" width="6.7" height="2.7" rx="0.9" stroke="currentColor" strokeWidth="1.1" />
              </svg>
            </span>
            居中便当
          </button>
          <button type="button" className={`hc-portal-action hc-portal-preset-btn${preset === 'focus' ? ' hc-portal-action-primary' : ''}`} disabled={busy || Boolean(draft)} aria-pressed={preset === 'focus'} onClick={() => openPreset('focus')}>
            <span className="hc-portal-preset-icon" aria-hidden="true">
              <svg width="16" height="12" viewBox="0 0 16 12" fill="none">
                <rect x="0.5" y="0.5" width="9.5" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
                <rect x="12" y="0.5" width="3.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.2" />
                <rect x="12" y="7" width="3.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </span>
            主角型
          </button>
          <button type="button" className={`hc-portal-action hc-portal-preset-btn${preset === 'index' ? ' hc-portal-action-primary' : ''}`} disabled={busy || Boolean(draft)} aria-pressed={preset === 'index'} onClick={() => openPreset('index')}>
            <span className="hc-portal-preset-icon" aria-hidden="true">
              <svg width="16" height="12" viewBox="0 0 16 12" fill="none">
                <rect x="0.5" y="0.5" width="6.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.2" />
                <rect x="9" y="0.5" width="6.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.2" />
                <rect x="0.5" y="7" width="6.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.2" />
                <rect x="9" y="7" width="6.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </span>
            索引型
          </button>
        </div>}
      </div>

      {preset && <div className="hc-card hc-portal-preset-panel">
        <p className="hc-hint">
          {preset === 'bento'
            ? '应用「居中便当」会将主卡片与 2×2 快捷入口集中在页面正中，并自动开启「页面居中」。'
            : '应用预设会替换两端排布，不会移除插件或内容。'}
        </p>
        <label className="hc-field">焦点模块
          <select className="hc-input" value={focus} onChange={(event) => setFocus(event.target.value)}>
            <option value="">不设置焦点</option>
            {view.modules.map((module) => <option key={module.id} value={module.id}>{module.title ?? module.plugin.name}</option>)}
          </select>
        </label>
        <fieldset><legend>入口（可选）</legend>
          {view.modules.filter((module) => moduleHasEntry(module) && module.id !== focus).map((module) => (
            <label key={module.id} className="hc-checkbox"><input type="checkbox" checked={entries.includes(module.id)} onChange={(event) => {
              const checked = event.target.checked
              setEntries((previous) => checked ? [...previous, module.id] : previous.filter((id) => id !== module.id))
            }} /> {module.title ?? module.plugin.name}</label>
          ))}
        </fieldset>
        <div className="hc-portal-layout-toolbar">
          <button type="button" className="hc-button hc-button-sm" disabled={busy || !presetPreview?.desktop.length} onClick={async () => {
            if (presetPreview && await onSave(presetPreview)) {
              if (preset === 'bento' && contentAlign !== 'center') {
                onChangeContentAlign?.('center')
              }
              setPreset(null)
            }
          }}>应用两端布局</button>
          <button type="button" className="hc-portal-action" disabled={busy} onClick={() => setPreset(null)}>取消预览</button>
        </div>
      </div>}

      {publishPreview && <div className="hc-card hc-portal-preset-panel" aria-label="发布预览">
        <strong>{publishPreview === 'legacy' ? '预览旧排布' : '预览已保存的双端布局'}</strong>
        <p className="hc-hint">{publishPreview === 'legacy' && legacy.source === 'compatibility'
          ? '此前没有旧排布快照，此处使用现存兼容模块顺序。'
          : '只切换访客看到的排布，不删除模块或内容。'}{draft ? ' 此操作不会发布尚未保存的微调草稿。' : ''}</p>
        <div className="hc-portal-layout-toolbar">
          <button type="button" className="hc-button hc-button-sm" disabled={busy} onClick={async () => {
            if (await onPublish(publishPreview)) setPublishPreview(null)
          }}>{publishPreview === 'legacy' ? '确认恢复旧排布' : '确认发布双端布局'}</button>
          <button type="button" className="hc-portal-action" disabled={busy} onClick={() => setPublishPreview(null)}>取消预览</button>
        </div>
      </div>}

      <div className={frameClass}>
        {device === 'mobile' && (
          <div className="hc-portal-mobile-preview-head" aria-hidden="true">
            <span className="hc-portal-mobile-preview-notch" />
            <span>390px · 手机视图</span>
          </div>
        )}
        {publishPreview === 'legacy' ? <div className="hc-portal-legacy-preview">
          {publishedPortalView({ ...portal, publishedLayout: 'legacy', legacySnapshot: legacy }, view.modules).modules.map((module) => (
            <PortalModuleView key={module.id} {...view} module={module} stream={view.streams.find((stream) => stream.moduleId === module.id)} />
          ))}
        </div> : publishPreview === 'grid' && saved ? <PortalGrid {...view} layouts={saved} device={device} centered={centered} />
          : presetPreview ? <PortalGrid {...view} layouts={presetPreview} device={device} centered={effectiveCentered} />
          : <PortalGridEditor key={device} {...view} layouts={layout} device={device} centered={centered} disabled={busy}
            onOpenSettings={onOpenSettings} onRemove={setRemoveId} onDuplicate={(id) => { const copy = onDuplicate(id); if (copy) place(copy, device) }}
            onChange={(placements) => setDraft((previous) => ({ ...(previous ?? layout), [device]: placements }))} />}
      </div>
      {removeModule && <PortalStudioDialog title={`移除「${removeModule.title ?? removeModule.plugin.name}」？`} subtitle="从空间移除模块"
        className="hc-portal-remove-dialog" onCancel={() => setRemoveId(null)} footer={<>
          <button type="button" className="hc-text-button" onClick={() => setRemoveId(null)}>取消</button>
          <button type="button" className="hc-button hc-portal-remove-confirm" disabled={busy} onClick={() => remove(removeModule.id)}>确认移除</button>
        </>}>
        <p>桌面和手机都将移除这个模块，不会卸载插件或删除其内容。</p>
        <p className="hc-hint">只想让当前设备不显示它？请选择「本端隐藏」。</p>
      </PortalStudioDialog>}
    </section>
  )
}

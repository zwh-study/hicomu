'use client'

import { useState } from 'react'
import type { SpaceAgentLayoutProposal } from '@/lib/ai-space-agent'
import { moduleHasEntry } from '@/lib/portal-layout'
import { buildPortalLayouts, type HomeLayoutPreset } from '@/lib/portal-layout-presets'
import type { PortalDevice, PortalLayouts } from '@/lib/types'
import { PortalGrid, type PortalGridProps } from './PortalGrid'
import { PortalGridEditor } from './PortalGridEditor'

type Props = Omit<PortalGridProps, 'layouts' | 'device' | 'renderControls'> & {
  saved: PortalLayouts | undefined
  busy: boolean
  onSave: (layouts: PortalLayouts) => Promise<boolean>
  proposal: SpaceAgentLayoutProposal | null
  onProposalDecision: (confirm: boolean) => void
}

export function PortalLayoutControls({ saved, busy, onSave, proposal, onProposalDecision, ...view }: Props) {
  const [device, setDevice] = useState<PortalDevice>('desktop')
  const [preset, setPreset] = useState<HomeLayoutPreset | null>(null)
  const [focus, setFocus] = useState('')
  const [entries, setEntries] = useState<string[]>([])
  const [draft, setDraft] = useState<PortalLayouts | null>(null)
  const preview = preset ? buildPortalLayouts({
    preset,
    modules: view.modules.map(({ plugin, ...module }) => ({ ...module, pluginId: plugin.id })),
    focalModuleId: focus || undefined,
    entryModuleIds: entries,
  }) : saved
  if (proposal) {
    const side = proposal.targetDevice
    const previous = proposal.expected.layouts?.[side] ?? []
    const next = proposal.layouts[side]
    const relevant = new Set([...previous, ...next].map((placement) => placement.moduleId))
    const changed = view.modules.filter((module) => {
      if (!relevant.has(module.id)) return false
      const index = previous.findIndex((placement) => placement.moduleId === module.id)
      const nextIndex = next.findIndex((placement) => placement.moduleId === module.id)
      return index !== nextIndex || JSON.stringify(previous[index]) !== JSON.stringify(next[nextIndex])
    })
    return <section aria-label="Agent 布局提案">
      <h2 className="hc-section-title">{side === 'desktop' ? '桌面' : '手机'}布局提案</h2>
      <p className="hc-hint">{changed.length ? `涉及：${changed.map((module) => module.title ?? module.plugin.name).join('、')}` : '没有可见模块发生变化'} · 另一端保持不变</p>
      <div className="hc-portal-layout-toolbar">
        <button type="button" className="hc-button" disabled={busy} onClick={() => onProposalDecision(true)}>确认应用提案</button>
        <button type="button" className="hc-text-button" disabled={busy} onClick={() => onProposalDecision(false)}>放弃提案</button>
      </div>
      {next.length ? <div className={side === 'mobile' ? 'hc-portal-mobile-preview' : undefined}>
        <PortalGrid {...view} layouts={proposal.layouts} device={side} />
      </div> : <p className="hc-hint">本端首页将不显示模块。</p>}
    </section>
  }
  return (
    <section className="hc-portal-layout-controls" aria-label="双端布局">
      <div className="hc-portal-layout-toolbar">
        <strong>快速开始</strong>
        <button type="button" className="hc-button" disabled={busy || Boolean(draft)} aria-pressed={preset === 'focus'} onClick={() => setPreset('focus')}>主角型</button>
        <button type="button" className="hc-button" disabled={busy || Boolean(draft)} aria-pressed={preset === 'index'} onClick={() => setPreset('index')}>索引型</button>
        <button type="button" className="hc-text-button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>桌面</button>
        <button type="button" className="hc-text-button" aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}>手机</button>
        {!preset && !draft && saved && <button type="button" className="hc-button" disabled={busy} onClick={() => setDraft(saved)}>微调布局</button>}
        {draft && <>
          <button type="button" className="hc-button" disabled={busy} onClick={async () => {
            if (await onSave(draft)) setDraft(null)
          }}>保存布局</button>
          <button type="button" className="hc-text-button" disabled={busy} onClick={() => setDraft(null)}>取消微调</button>
        </>}
      </div>
      {preset && (
        <div className="hc-card hc-portal-preset-panel">
          <p className="hc-hint">选取已有模块。应用预设会替换两端排布，但不会移除插件或内容。</p>
          <label className="hc-field">焦点模块
            <select className="hc-input" value={focus} onChange={(event) => setFocus(event.target.value)}>
              <option value="">不设置焦点</option>
              {view.modules.map((module) => <option key={module.id} value={module.id}>{module.title ?? module.plugin.name}</option>)}
            </select>
          </label>
          <fieldset>
            <legend>入口（可选）</legend>
            {view.modules.filter((module) => moduleHasEntry(module) && module.id !== focus).map((module) => (
              <label key={module.id}>
                <input type="checkbox" checked={entries.includes(module.id)} onChange={(event) => {
                  const checked = event.target.checked
                  setEntries((previous) => checked ? [...previous, module.id] : previous.filter((id) => id !== module.id))
                }} /> {module.title ?? module.plugin.name}
              </label>
            ))}
          </fieldset>
          <div className="hc-portal-layout-toolbar">
            <button type="button" className="hc-button" disabled={busy || !preview?.desktop.length} onClick={async () => {
              if (preview && await onSave(preview)) setPreset(null)
            }}>应用两端布局</button>
            <button type="button" className="hc-text-button" disabled={busy} onClick={() => setPreset(null)}>取消预览</button>
          </div>
        </div>
      )}
      {draft ? (
        <div className={device === 'mobile' ? 'hc-portal-mobile-preview' : undefined}>
          <PortalGridEditor key={device} {...view} layouts={draft} device={device} disabled={busy}
            onChange={(placements) => setDraft((previous) => previous && ({ ...previous, [device]: placements }))} />
        </div>
      ) : preview && preview[device].length ? (
        <div className={device === 'mobile' ? 'hc-portal-mobile-preview' : undefined}>
          <PortalGrid {...view} layouts={preview} device={device} />
        </div>
      ) : <p className="hc-hint">{preset ? '请先选择焦点或入口。' : saved ? '这一端还没有可显示的模块。' : '选一个预设，预览首页的新排布。'}</p>}
    </section>
  )
}

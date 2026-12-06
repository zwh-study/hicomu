'use client'

import { useState } from 'react'
import type { PluginRenderMode } from '@/lib/plugin-runtime'
import CommunityPluginFrame from './CommunityPluginFrame'

/**
 * Interactive sandbox preview for site admins reviewing a submitted plugin version.
 * Supports switching render surface (widget / backdrop / page) and light / dark theme
 * with host API calls strictly disabled.
 */
export function AdminPluginPreview({
  title,
  code,
  libSources,
  embedDomains,
  initialMode,
  permissions,
  libs,
}: {
  title: string
  code: string
  libSources: string[]
  embedDomains: string[]
  initialMode: PluginRenderMode
  permissions: string[]
  libs: string[]
}) {
  const [mode, setMode] = useState<PluginRenderMode>(initialMode)
  const [theme, setTheme] = useState<'light' | 'dark'>('dark')

  return (
    <div className="hc-plib">
      <div className="hc-card hc-plib-toolbar">
        <div className="hc-plib-filter-row">
          <div className="hc-mode-switch" role="group" aria-label="审核预览画幅">
            <button
              type="button"
              className={`hc-mode-switch-btn${mode === 'widget' ? ' hc-mode-switch-btn-active' : ''}`}
              onClick={() => setMode('widget')}
            >
              小部件
            </button>
            <button
              type="button"
              className={`hc-mode-switch-btn${mode === 'backdrop' ? ' hc-mode-switch-btn-active' : ''}`}
              onClick={() => setMode('backdrop')}
            >
              动态背景
            </button>
            <button
              type="button"
              className={`hc-mode-switch-btn${mode === 'page' ? ' hc-mode-switch-btn-active' : ''}`}
              onClick={() => setMode('page')}
            >
              全页
            </button>
          </div>

          <div className="hc-mode-switch" role="group" aria-label="审核预览明暗">
            <button
              type="button"
              className={`hc-mode-switch-btn${theme === 'light' ? ' hc-mode-switch-btn-active' : ''}`}
              onClick={() => setTheme('light')}
            >
              浅色
            </button>
            <button
              type="button"
              className={`hc-mode-switch-btn${theme === 'dark' ? ' hc-mode-switch-btn-active' : ''}`}
              onClick={() => setTheme('dark')}
            >
              深色
            </button>
          </div>
        </div>

        <div className="hc-plib-meta">
          <span>权限：{permissions.length > 0 ? permissions.join(', ') : '无（纯展示）'}</span>
          {libs.length > 0 ? <span>内置库：{libs.join(', ')}</span> : null}
          {embedDomains.length > 0 ? <span>外链域名：{embedDomains.join(', ')}</span> : null}
        </div>
      </div>

      <div className={`hc-plib-stage hc-plib-stage-${theme} hc-plib-stage-${mode}`}>
        <CommunityPluginFrame
          className={mode === 'page' ? 'hc-plib-page-frame' : undefined}
          html={code}
          title={title}
          allowApi={false}
          mode={mode}
          libSources={libSources}
          embedDomains={embedDomains}
          hostTheme={theme}
        />
      </div>
    </div>
  )
}

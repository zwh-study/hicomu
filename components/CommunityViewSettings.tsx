'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { PluginManifest, Prefs } from '@/lib/types'

/**
 * Per-community "我的视图" panel: which home modules this viewer sees. Only the viewer's
 * own prefs are written — the community's configuration is never touched.
 */
export function CommunityViewSettings({
  communityId,
  plugins,
  initialPrefs,
}: {
  communityId: string
  plugins: PluginManifest[]
  initialPrefs: Prefs
}) {
  const [hidden, setHidden] = useState<string[]>(
    initialPrefs.perCommunity[communityId]?.hiddenModules ?? [],
  )
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const router = useRouter()

  async function toggle(pluginId: string, shown: boolean) {
    const previous = hidden
    const next = shown ? previous.filter((id) => id !== pluginId) : [...previous, pluginId]
    setHidden(next)
    setStatus('saving')
    try {
      const res = await fetch('/api/prefs', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        // Send only this community's entry: the server shallow-merges per community, so
        // sibling communities and this one's theme setting survive untouched.
        body: JSON.stringify({ perCommunity: { [communityId]: { hiddenModules: next } } }),
      })
      if (!res.ok) {
        setHidden(previous)
        setStatus('error')
        return
      }
      setStatus('saved')
      router.refresh()
    } catch {
      setHidden(previous)
      setStatus('error')
    }
  }

  return (
    <details className="hc-card hc-view-settings">
      <summary>我的视图</summary>
      {plugins.length === 0 ? (
        <p className="hc-hint">这个社区还没有可隐藏的模块。</p>
      ) : (
        <>
          <p className="hc-hint">只影响你自己看到的模块，不会改动社区设置。</p>
          {plugins.map((plugin) => (
            <label key={plugin.id} className="hc-checkbox hc-view-option">
              <input
                type="checkbox"
                checked={!hidden.includes(plugin.id)}
                onChange={(event) => toggle(plugin.id, event.target.checked)}
                disabled={status === 'saving'}
              />
              显示「{plugin.name}」
            </label>
          ))}
        </>
      )}
      {status === 'saved' ? <p className="hc-hint">已保存。</p> : null}
      {status === 'error' ? <p className="hc-error">保存失败，请稍后再试。</p> : null}
    </details>
  )
}

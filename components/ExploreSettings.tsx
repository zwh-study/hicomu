'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Space } from '@/lib/types'

async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
  } catch {
    // Non-JSON body — keep the fallback.
  }
  return fallback
}

/**
 * Name and intro for the site explore space. It is fixed page chrome, not a layout
 * module, so site admins edit it here next to the theme and the module studio.
 */
export function ExploreSettings({ space }: { space: Space }) {
  const [name, setName] = useState(space.name)
  const [intro, setIntro] = useState(space.intro)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function save() {
    setMessage('')
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/explore', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, intro }),
      })
      if (!res.ok) {
        setError(await errorText(res, '保存失败，请稍后再试'))
        return
      }
      setMessage('探索页资料已保存')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="hc-settings">
      <section className="hc-card">
        <h2 className="hc-section-title">探索页资料</h2>
        <label className="hc-field">
          名字
          <input
            className="hc-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="探索"
            maxLength={40}
          />
        </label>
        <label className="hc-field">
          简介
          <textarea
            className="hc-textarea"
            value={intro}
            onChange={(event) => setIntro(event.target.value)}
            placeholder="一句话说明这里汇集什么"
            rows={3}
            maxLength={300}
          />
        </label>
        <button className="hc-button" type="button" onClick={() => void save()} disabled={busy}>
          保存
        </button>
        <p className="hc-hint">探索页对所有访客公开，不能改成私有。</p>
      </section>

      {message ? (
        <p className="hc-hint" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="hc-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

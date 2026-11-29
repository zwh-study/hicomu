'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { HomeVisibility, Space } from '@/lib/types'

/** The API answers `{error, message}`; `message` is already user-facing Chinese. */
async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
  } catch {
    // Non-JSON body — keep the fallback.
  }
  return fallback
}

function initialVisibility(value: Space['visibility']): HomeVisibility {
  return value === 'friends' || value === 'public' ? value : 'self'
}

/**
 * The owner's home settings: name/intro and the privacy switch. Layout, module plugins
 * and the theme live on the sibling layout/theme page.
 */
export function HomeSettings({ home }: { home: Space }) {
  const [name, setName] = useState(home.name)
  const [intro, setIntro] = useState(home.intro)
  const [visibility, setVisibility] = useState<HomeVisibility>(initialVisibility(home.visibility))
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const router = useRouter()

  async function patch(body: unknown, okText: string, busyKey: string): Promise<boolean> {
    setMessage('')
    setError('')
    setBusy(busyKey)
    try {
      const res = await fetch(`/api/homes/${home.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        setError(await errorText(res, '保存失败，请稍后再试'))
        return false
      }
      setMessage(okText)
      router.refresh()
      return true
    } catch {
      setError('网络异常，请稍后再试')
      return false
    } finally {
      setBusy('')
    }
  }

  async function saveInfo() {
    await patch({ name, intro }, '家的资料已保存', 'info')
  }

  /** The privacy switch applies immediately; a failed save rolls the select back. */
  async function chooseVisibility(next: HomeVisibility) {
    if (next === visibility || busy !== '') return
    const previous = visibility
    setVisibility(next)
    const ok = await patch({ visibility: next }, '可见性已更新', 'visibility')
    if (!ok) setVisibility(previous)
  }

  return (
    <div className="hc-settings">
      <section className="hc-card">
        <h2 className="hc-section-title">主页布局与主题</h2>
        <p className="hc-hint">拖拽模块、实时预览；家的主题色也在那里。</p>
        <Link className="hc-button" href={`/h/${home.slug}/settings/layout`}>
          打开布局与主题 →
        </Link>
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">家的资料</h2>
        <label className="hc-field">
          名字
          <input
            className="hc-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="家的名字"
            maxLength={40}
          />
        </label>
        <label className="hc-field">
          简介
          <textarea
            className="hc-textarea"
            value={intro}
            onChange={(event) => setIntro(event.target.value)}
            placeholder="一两句话介绍你的家"
            rows={3}
            maxLength={300}
          />
        </label>
        <button className="hc-button" type="button" onClick={() => void saveInfo()} disabled={busy !== ''}>
          保存
        </button>
        <p className="hc-hint">地址是 /h/{home.slug}，跟随 HC号，不可修改。</p>
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">谁能看</h2>
        <label className="hc-field">
          可见性
          <select
            className="hc-input"
            value={visibility}
            disabled={busy !== ''}
            onChange={(event) => void chooseVisibility(event.target.value as HomeVisibility)}
          >
            <option value="self">仅自己（只有你能看）</option>
            <option value="friends">朋友可见（私友能看，不能写）</option>
            <option value="public">公开（不限于朋友）</option>
          </select>
        </label>
        <p className="hc-hint">朋友和访客只能看，家只有你能写。修改后立即生效。</p>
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

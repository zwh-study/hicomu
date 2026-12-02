'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { compressAvatarImage } from '@/lib/image-compress'
import { isCommunityMediaUrl } from '@/lib/media-url'
import type { Space } from '@/lib/types'
import { Avatar } from './Avatar'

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
 * Avatar + theme colour for the layout/theme page. The community avatar is a Space
 * image; a home uses the owner's profile avatar, so only the theme colour applies there.
 */
export function SpaceAppearance({
  space,
  apiBase,
}: {
  space: Space
  /** Overrides the kind-derived API base; the explore settings use `/api/explore`. */
  apiBase?: string
}) {
  const kind = space.kind
  const base =
    apiBase ?? (kind === 'community' ? `/api/communities/${space.id}` : `/api/homes/${space.id}`)
  const [primary, setPrimary] = useState(space.theme.primary)
  const [homeStyle, setHomeStyle] = useState<'standard' | 'hc'>(space.homeStyle === 'hc' ? 'hc' : 'standard')
  const [avatarImage, setAvatarImage] = useState<string | null>(space.avatarImage ?? null)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const avatarRef = useRef<HTMLInputElement | null>(null)
  const router = useRouter()

  function clearStatus() {
    setMessage('')
    setError('')
  }

  async function patch(body: unknown, okText: string, busyKey: string): Promise<boolean> {
    clearStatus()
    setBusy(busyKey)
    try {
      const res = await fetch(base, {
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

  async function saveTheme() {
    await patch({ primary }, '主题色已保存', 'theme')
  }

  async function saveHomeStyle() {
    await patch({ homeStyle }, '社区主页样式已保存', 'homeStyle')
  }

  async function uploadAvatar(file: File | undefined) {
    if (!file || busy) return
    if (kind !== 'community') return
    clearStatus()
    setBusy('avatar')
    try {
      const prepared = await compressAvatarImage(file)
      const form = new FormData()
      form.append('file', prepared)
      const res = await fetch(`/api/communities/${space.id}/media`, { method: 'POST', body: form })
      if (!res.ok) {
        setError('社区头像上传失败')
        return
      }
      const data = (await res.json().catch(() => ({}))) as { url?: unknown }
      if (!isCommunityMediaUrl(data.url, space.id)) {
        setError('社区头像上传失败')
        return
      }
      const ok = await patch({ avatarImage: data.url }, '社区头像已保存', 'avatar')
      if (!ok) return
      setAvatarImage(data.url)
    } catch {
      setError('图片处理失败，换一张试试')
    } finally {
      setBusy('')
      if (avatarRef.current) avatarRef.current.value = ''
    }
  }

  async function removeAvatar() {
    if (busy) return
    const ok = await patch({ avatarImage: null }, '已恢复为主题色头像', 'avatar')
    if (ok) setAvatarImage(null)
  }

  return (
    <div className="hc-settings">
      {kind === 'community' ? (
        <section className="hc-card">
          <h2 className="hc-section-title">社区头像</h2>
          <div className="hc-profile-avatar-row">
            <Avatar name={space.name} color={primary} image={avatarImage} size={56} />
            <div className="hc-profile-avatar-actions">
              <input
                ref={avatarRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                onChange={(event) => void uploadAvatar(event.target.files?.[0])}
              />
              <button
                type="button"
                className="hc-text-button"
                disabled={busy !== ''}
                onClick={() => avatarRef.current?.click()}
              >
                {busy === 'avatar' ? '处理中…' : avatarImage ? '换一张' : '上传社区头像'}
              </button>
              {avatarImage ? (
                <button
                  type="button"
                  className="hc-text-button"
                  disabled={busy !== ''}
                  onClick={() => void removeAvatar()}
                >
                  移除图片
                </button>
              ) : null}
            </div>
          </div>
          <p className="hc-hint">显示在切换器、消息列表和主页头部。</p>
        </section>
      ) : null}

      <section className="hc-card">
        <h2 className="hc-section-title">主题</h2>
        <label className="hc-field">
          主题色
          <span className="hc-color-row">
            <input
              className="hc-color-input"
              type="color"
              value={primary}
              onChange={(event) => setPrimary(event.target.value)}
              aria-label="主题色"
            />
            <span className="hc-color-value">{primary}</span>
          </span>
        </label>
        <button className="hc-button" type="button" onClick={() => void saveTheme()} disabled={busy !== ''}>
          保存主题色
        </button>
        {kind === 'home' ? (
          <p className="hc-hint">家的头像与名字在「我的 → 编辑资料」修改。</p>
        ) : null}
      </section>

      {kind === 'community' ? (
        <section className="hc-card">
          <h2 className="hc-section-title">社区主页样式</h2>
          <label className="hc-field">
            样式
            <select
              className="hc-input"
              value={homeStyle}
              onChange={(event) => setHomeStyle(event.target.value === 'hc' ? 'hc' : 'standard')}
            >
              <option value="standard">标准卡片</option>
              <option value="hc">HC 满版（宽屏三列，内容撑满）</option>
            </select>
          </label>
          <button className="hc-button" type="button" onClick={() => void saveHomeStyle()} disabled={busy !== ''}>
            保存样式
          </button>
          <p className="hc-hint">HC 满版让社区主页撑满宽度，博客流用三列卡片；博客列表和详情页不受影响。</p>
        </section>
      ) : null}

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

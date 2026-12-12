'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  type SiteAnnouncement,
} from '@/lib/announcement-shared'

/** Site admin editor for the one site-wide announcement. */
export function AnnouncementEditor({ initial }: { initial: SiteAnnouncement | null }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [enabled, setEnabled] = useState(initial?.enabled ?? false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function save() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const res = await fetch('/api/announcement', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, body, enabled }),
      })
      if (!res.ok) {
        setError(res.status === 403 ? '只有站点管理员能修改公告' : '保存失败，请检查标题和正文')
        return
      }
      setMessage(enabled ? '公告已保存并发布' : '公告已保存为草稿')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="hc-settings hc-ann-editor">
      <p className="hc-hint">
        全站公告会以弹窗出现在所有页面；读者关掉后，下一次修改前不会再弹。
      </p>

      <label className="hc-field">
        <span>标题</span>
        <input
          className="hc-input"
          value={title}
          maxLength={ANNOUNCEMENT_TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="例如：站点维护通知"
        />
      </label>

      <label className="hc-field">
        <span>正文</span>
        <textarea
          className="hc-input hc-ann-editor-body"
          value={body}
          maxLength={ANNOUNCEMENT_BODY_MAX}
          onChange={(event) => setBody(event.target.value)}
          placeholder="支持换行，纯文本展示"
        />
      </label>

      <label className="hc-checkbox">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        发布（已注册用户下次打开页面会看到弹窗）
      </label>

      {message ? <p className="hc-form-ok">{message}</p> : null}
      {error ? <p className="hc-form-error">{error}</p> : null}

      <div className="hc-form-actions">
        <button className="hc-button" type="button" disabled={busy} onClick={() => void save()}>
          {busy ? '保存中…' : '保存公告'}
        </button>
      </div>

      {initial ? (
        <p className="hc-hint">
          上次修改：{new Date(initial.updatedAt).toLocaleString()} · {initial.updatedBy}
          {initial.enabled ? ' · 已发布' : ' · 草稿'}
        </p>
      ) : null}

      {title.trim() && body.trim() ? (
        <div className="hc-ann-preview">
          <span className="hc-ann-preview-label">预览</span>
          <div className="hc-ann-card">
            <span className="hc-ann-kicker">站点公告</span>
            <h2 className="hc-ann-title">{title}</h2>
            <p className="hc-ann-body">{body}</p>
          </div>
        </div>
      ) : null}
    </section>
  )
}

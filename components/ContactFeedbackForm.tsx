'use client'

import { useState } from 'react'
import type { FeedbackCategory, FeedbackItem } from '@/lib/feedback'

const CATEGORIES: Array<{ value: FeedbackCategory; label: string }> = [
  { value: 'feature', label: '功能建议' },
  { value: 'bug', label: 'Bug 反馈' },
  { value: 'privacy', label: '账号与隐私' },
  { value: 'report', label: '内容举报' },
  { value: 'other', label: '其他联系' },
]

export function ContactFeedbackForm({
  signedIn,
  initialMine = [],
}: {
  signedIn: boolean
  initialMine?: FeedbackItem[]
}) {
  const [category, setCategory] = useState<FeedbackCategory>('feature')
  const [contact, setContact] = useState('')
  const [content, setContent] = useState('')
  const [mine, setMine] = useState<FeedbackItem[]>(initialMine)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!content.trim() || busy) return
    setBusy(true)
    setError('')
    setSent(false)
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          category,
          ...(signedIn ? {} : { contact: contact.trim() }),
          content: content.trim(),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        item?: FeedbackItem
        message?: string
      }
      if (!res.ok || !data.ok) {
        setError(data.message || '提交失败，请稍后再试')
        return
      }
      setContent('')
      setSent(true)
      if (signedIn && data.item) {
        setMine((prev) => [data.item!, ...prev])
      }
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <form className="hc-form" onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <label className="hc-field">
          <span>反馈类型</span>
          <select
            className="hc-input"
            value={category}
            onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>

        {!signedIn ? (
          <label className="hc-field">
            <span>联系方式（选填）</span>
            <input
              className="hc-input"
              maxLength={120}
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="邮箱或其他方便回访的方式（登录后可直接在站内收回复）"
            />
          </label>
        ) : null}

        <label className="hc-field">
          <span>反馈内容</span>
          <textarea
            className="hc-input"
            rows={4}
            maxLength={2000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="请描述你遇到的问题、建议或需要处理的账号/内容信息…"
            required
          />
        </label>

        {error ? (
          <p className="hc-error" role="alert" style={{ margin: 0 }}>
            {error}
          </p>
        ) : null}
        {sent ? (
          <p className="hc-hint" role="status" style={{ margin: 0, color: 'var(--hc-primary-ink)' }}>
            {signedIn
              ? '已提交！管理员处理或回复后，你可以直接在本页下方查看站内回复。'
              : '已提交！站长与管理员会在后台查看并尽快处理。'}
          </p>
        ) : null}

        <div>
          <button className="hc-button" type="submit" disabled={busy || !content.trim()}>
            {busy ? '提交中…' : '提交反馈'}
          </button>
        </div>
      </form>

      {signedIn && mine.length > 0 ? (
        <section style={{ display: 'grid', gap: 10, paddingTop: 12, borderTop: '1px solid var(--hc-border)' }}>
          <h2 style={{ margin: 0, fontSize: 15 }}>我的反馈与站内回复</h2>
          {mine.map((item) => (
            <article
              key={item.id}
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid var(--hc-border)',
                background: 'var(--hc-surface-subtle)',
                display: 'grid',
                gap: 6,
                fontSize: 13.5,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="hc-plib-tag">
                  {CATEGORIES.find((c) => c.value === item.category)?.label ?? item.category} ·{' '}
                  {item.reply ? '已回复' : item.status === 'resolved' ? '已处理' : '待处理'}
                </span>
                <span className="hc-hint" style={{ fontSize: 12 }}>
                  {new Date(item.createdAt).toLocaleString('zh-CN')}
                </span>
              </div>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{item.content}</p>
              {item.reply ? (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--hc-primary-soft)',
                    fontSize: 13,
                  }}
                >
                  <strong>管理员回复：</strong>
                  <span>{item.reply}</span>
                </div>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}
    </div>
  )
}

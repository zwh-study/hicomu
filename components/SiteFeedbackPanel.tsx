'use client'

import { useState } from 'react'
import type { FeedbackItem, FeedbackStatus } from '@/lib/feedback'

const CATEGORY_LABEL: Record<string, string> = {
  feature: '功能建议',
  bug: 'Bug 反馈',
  privacy: '账号与隐私',
  report: '内容举报',
  other: '其他联系',
}

export function SiteFeedbackPanel({ initial }: { initial: FeedbackItem[] }) {
  const [items, setItems] = useState<FeedbackItem[]>(initial)
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')

  const pendingCount = items.filter((i) => i.status === 'pending').length

  async function toggleStatus(item: FeedbackItem) {
    const nextStatus: FeedbackStatus = item.status === 'pending' ? 'resolved' : 'pending'
    setBusyId(item.id)
    setError('')
    try {
      const res = await fetch('/api/feedback', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: item.id, status: nextStatus }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; item?: FeedbackItem; message?: string }
      if (!res.ok || !data.ok || !data.item) {
        setError(data.message || '操作失败')
        return
      }
      setItems((prev) => prev.map((x) => (x.id === item.id ? data.item! : x)))
    } catch {
      setError('网络异常')
    } finally {
      setBusyId('')
    }
  }

  async function sendReply(item: FeedbackItem) {
    const text = (replyDrafts[item.id] ?? '').trim()
    if (!text) return
    setBusyId(item.id)
    setError('')
    try {
      const res = await fetch('/api/feedback', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: item.id, status: 'resolved', reply: text }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; item?: FeedbackItem; message?: string }
      if (!res.ok || !data.ok || !data.item) {
        setError(data.message || '回复失败')
        return
      }
      setItems((prev) => prev.map((x) => (x.id === item.id ? data.item! : x)))
      setReplyDrafts((prev) => ({ ...prev, [item.id]: '' }))
    } catch {
      setError('网络异常')
    } finally {
      setBusyId('')
    }
  }

  async function removeItem(id: string) {
    setBusyId(id)
    setError('')
    try {
      const res = await fetch('/api/feedback', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string }
      if (!res.ok || !data.ok) {
        setError(data.message || '删除失败')
        return
      }
      setItems((prev) => prev.filter((x) => x.id !== id))
    } catch {
      setError('网络异常')
    } finally {
      setBusyId('')
    }
  }

  return (
    <section className="hc-card" id="site-feedback">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <h2 className="hc-section-title" style={{ margin: 0 }}>
          用户反馈收件箱{pendingCount > 0 ? `（${pendingCount} 条待处理）` : ''}
        </h2>
      </div>
      {error ? (
        <p className="hc-error" role="alert" style={{ margin: '8px 0 0' }}>
          {error}
        </p>
      ) : null}
      {items.length === 0 ? (
        <p className="hc-hint" style={{ margin: '10px 0 0' }}>
          暂无用户反馈。
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
          {items.map((item) => (
            <article
              key={item.id}
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                border: '1px solid var(--hc-border)',
                background: 'var(--hc-surface-subtle)',
                display: 'grid',
                gap: 8,
                opacity: item.status === 'resolved' ? 0.82 : 1,
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                  <span className="hc-plib-tag">{CATEGORY_LABEL[item.category] ?? item.category}</span>
                  <strong>{item.displayName || item.username || '未登录访客'}</strong>
                  {item.username ? <span className="hc-hint">@{item.username}</span> : null}
                  {item.contact ? <span className="hc-hint">联系：{item.contact}</span> : null}
                </div>
                <span className="hc-hint" style={{ fontSize: 12 }}>
                  {new Date(item.createdAt).toLocaleString('zh-CN')}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{item.content}</p>
              {item.reply ? (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--hc-primary-soft)',
                    fontSize: 13,
                    lineHeight: 1.55,
                  }}
                >
                  <strong>站内回复（@{item.repliedBy || '管理员'}）：</strong>
                  <span>{item.reply}</span>
                </div>
              ) : null}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  className="hc-input"
                  style={{ flex: 1, fontSize: 12.5, padding: '6px 10px' }}
                  maxLength={1000}
                  value={replyDrafts[item.id] ?? ''}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  placeholder={item.reply ? '更新站内回复…' : '输入站内回复（用户将在联系页面看到）…'}
                />
                <button
                  type="button"
                  className="hc-button hc-button-sm"
                  disabled={busyId === item.id || !(replyDrafts[item.id] ?? '').trim()}
                  onClick={() => void sendReply(item)}
                >
                  回复并处理
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12.5 }}>
                <button
                  type="button"
                  className="hc-text-button"
                  disabled={busyId === item.id}
                  onClick={() => void toggleStatus(item)}
                >
                  {item.status === 'pending' ? '标记已处理' : '恢复待处理'}
                </button>
                <button
                  type="button"
                  className="hc-text-button"
                  style={{ color: 'var(--hc-danger)' }}
                  disabled={busyId === item.id}
                  onClick={() => void removeItem(item.id)}
                >
                  删除
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

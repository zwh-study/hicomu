'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/** Hide/restore for a question or an answer; same kernel content contract as the feed. */
export function QaActions({
  spaceId,
  itemId,
  mine,
  canModerate,
  hidden,
  featured,
  redirectOnDelete,
}: {
  spaceId: string
  itemId: string
  mine: boolean
  canModerate: boolean
  hidden: boolean
  /** `undefined` hides the feature toggle (answers); a boolean is the question's state. */
  featured?: boolean
  redirectOnDelete?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const router = useRouter()

  async function request(method: 'DELETE' | 'PATCH', action: 'restore' | 'feature' | 'unfeature' = 'restore') {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${spaceId}/content/qa/${itemId}`, {
        method,
        ...(method === 'PATCH'
          ? {
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action }),
            }
          : {}),
      })
      if (!res.ok) {
        setError(res.status === 403 ? '没有权限' : '操作失败，请稍后再试')
        return
      }
      if (method === 'DELETE' && redirectOnDelete && mine && !canModerate) {
        router.push(redirectOnDelete)
        router.refresh()
        return
      }
      router.refresh()
    } catch {
      setError('操作失败，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  if (hidden && canModerate) {
    return (
      <span className="hc-qa-actions">
        <button className="hc-text-button" type="button" disabled={busy} onClick={() => request('PATCH', 'restore')}>
          {busy ? '恢复中…' : '恢复'}
        </button>
        {error ? <span className="hc-error">{error}</span> : null}
      </span>
    )
  }

  if (hidden || (!mine && !canModerate)) return null

  return (
    <span className="hc-qa-actions">
      {canModerate && featured !== undefined && !hidden ? (
        <button
          className="hc-text-button"
          type="button"
          disabled={busy}
          onClick={() => request('PATCH', featured ? 'unfeature' : 'feature')}
        >
          {busy ? '处理中…' : featured ? '取消精选' : '精选'}
        </button>
      ) : null}
      <button className="hc-text-button" type="button" disabled={busy} onClick={() => request('DELETE')}>
        {busy ? '处理中…' : mine ? '删除' : '隐藏'}
      </button>
      {error ? <span className="hc-error">{error}</span> : null}
    </span>
  )
}

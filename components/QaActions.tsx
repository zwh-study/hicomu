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
  redirectOnDelete,
}: {
  spaceId: string
  itemId: string
  mine: boolean
  canModerate: boolean
  hidden: boolean
  redirectOnDelete?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const router = useRouter()

  async function request(method: 'DELETE' | 'PATCH') {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${spaceId}/content/qa/${itemId}`, {
        method,
        ...(method === 'PATCH'
          ? {
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'restore' }),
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
        <button className="hc-text-button" type="button" disabled={busy} onClick={() => request('PATCH')}>
          {busy ? '恢复中…' : '恢复'}
        </button>
        {error ? <span className="hc-error">{error}</span> : null}
      </span>
    )
  }

  if (hidden || (!mine && !canModerate)) return null

  return (
    <span className="hc-qa-actions">
      <button className="hc-text-button" type="button" disabled={busy} onClick={() => request('DELETE')}>
        {busy ? '处理中…' : mine ? '删除' : '隐藏'}
      </button>
      {error ? <span className="hc-error">{error}</span> : null}
    </span>
  )
}

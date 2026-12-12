'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export function AddFriendButton({ username }: { username: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const router = useRouter()

  async function add() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/friends', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: unknown }
        setError(typeof data.message === 'string' ? data.message : '添加失败')
        return
      }
      // Re-render the server page so the row moves from 可添加 to 私友.
      router.refresh()
    } catch {
      setError('网络异常')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className="hc-text-button"
      disabled={busy}
      title={error || '加为私友'}
      onClick={() => void add()}
    >
      {busy ? '添加中…' : error || '加为私友'}
    </button>
  )
}

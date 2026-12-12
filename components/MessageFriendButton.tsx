'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/** Open (or reuse) the DM thread with a friend and jump straight into it. */
export function MessageFriendButton({ username }: { username: string }) {
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function open() {
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch('/api/dm/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: username }),
      })
      if (!res.ok) return
      const data = (await res.json()) as { threadId?: unknown }
      if (typeof data.threadId === 'string') router.push(`/messages/${data.threadId}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" className="hc-text-button" disabled={busy} onClick={() => void open()}>
      {busy ? '打开中…' : '发消息'}
    </button>
  )
}

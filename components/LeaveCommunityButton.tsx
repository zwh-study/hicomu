'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Two-step leave button for non-owner community members.
 * Calls POST /api/communities/[id]/leave and returns the user to /communities.
 */
export function LeaveCommunityButton({
  spaceId,
  communityName,
  className = '',
}: {
  spaceId: string
  communityName: string
  className?: string
}) {
  const router = useRouter()
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), 5000)
    return () => window.clearTimeout(timer)
  }, [armed])

  async function onClick() {
    if (busy) return
    if (!armed) {
      setError('')
      setArmed(true)
      return
    }
    setArmed(false)
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`/api/communities/${spaceId}/leave`, { method: 'POST' })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: string } | null
        setError(data?.message || '退出社区失败')
        return
      }
      document.cookie = 'hicomu_current_community=; Path=/; Max-Age=0; SameSite=Lax'
      router.push('/communities')
      router.refresh()
    } catch {
      setError('网络异常，退出失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <button
        type="button"
        className={armed ? 'hc-text-button hc-text-button-confirm' : 'hc-text-button'}
        disabled={busy}
        onClick={() => void onClick()}
        aria-label={`退出 ${communityName}`}
      >
        {busy ? '退出中…' : armed ? '再点一次确认退出' : '退出社区'}
      </button>
      {error ? (
        <span className="hc-error" role="alert" style={{ fontSize: 12 }}>
          {error}
        </span>
      ) : null}
    </span>
  )
}

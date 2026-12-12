'use client'

import { useState } from 'react'

export function QaFollowButton({
  spaceId,
  questionId,
  initialFollowing,
}: {
  spaceId: string
  questionId: string
  initialFollowing: boolean
}) {
  const [following, setFollowing] = useState(initialFollowing)
  const [busy, setBusy] = useState(false)

  async function toggle() {
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${spaceId}/qa/follows`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionId, action: following ? 'unfollow' : 'follow' }),
      })
      const data = (await res.json().catch(() => null)) as { following?: unknown } | null
      if (res.ok) setFollowing(data?.following === true)
    } catch {
      // Keep the old state; the next page load is the source of truth.
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className={following ? 'hc-blog-social-btn hc-blog-social-on' : 'hc-blog-social-btn'}
      disabled={busy}
      onClick={() => void toggle()}
    >
      {following ? '★ 已关注' : '☆ 关注问题'}
    </button>
  )
}

'use client'

import { useState } from 'react'

/** Like control for a blog article. Server pages pass the initial state. */
export function BlogSocialBar({
  spaceId,
  postId,
  initialLiked,
  initialLikeCount,
}: {
  spaceId: string
  postId: string
  initialLiked: boolean
  initialLikeCount: number
}) {
  const [liked, setLiked] = useState(initialLiked)
  const [likeCount, setLikeCount] = useState(initialLikeCount)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function toggleLike() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`/api/communities/${spaceId}/blog/likes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contentId: postId,
          action: liked ? 'unlike' : 'like',
        }),
      })
      const data = (await res.json().catch(() => null)) as
        | { count?: unknown; liked?: unknown }
        | null
      if (!res.ok) {
        setError('操作失败，请稍后再试')
        return
      }
      setLiked(data?.liked === true)
      if (typeof data?.count === 'number') setLikeCount(data.count)
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="hc-blog-social">
      <button
        type="button"
        className={liked ? 'hc-blog-social-btn hc-blog-social-on' : 'hc-blog-social-btn'}
        disabled={busy}
        onClick={() => void toggleLike()}
        aria-pressed={liked}
      >
        {liked ? '♥' : '♡'} {likeCount}
      </button>
      {error ? <span className="hc-error">{error}</span> : null}
    </div>
  )
}

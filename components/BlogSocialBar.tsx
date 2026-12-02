'use client'

import { useState } from 'react'

/** Like + follow controls for a blog article. Server pages pass the initial state. */
export function BlogSocialBar({
  spaceId,
  postId,
  initialLiked,
  initialLikeCount,
  initialFollowing,
  canFollow = true,
}: {
  spaceId: string
  postId: string
  initialLiked: boolean
  initialLikeCount: number
  initialFollowing: boolean
  /** Following is a community-member action; public non-member readers only like. */
  canFollow?: boolean
}) {
  const [liked, setLiked] = useState(initialLiked)
  const [likeCount, setLikeCount] = useState(initialLikeCount)
  const [following, setFollowing] = useState(initialFollowing)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function react(kind: 'like' | 'follow') {
    if (busy) return
    setBusy(kind)
    setError('')
    try {
      const res = await fetch(`/api/communities/${spaceId}/blog/${kind === 'like' ? 'likes' : 'follows'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contentId: postId,
          action:
            kind === 'like'
              ? liked
                ? 'unlike'
                : 'like'
              : following
                ? 'unfollow'
                : 'follow',
        }),
      })
      const data = (await res.json().catch(() => null)) as
        | { count?: unknown; liked?: unknown; following?: unknown }
        | null
      if (!res.ok) {
        setError('操作失败，请稍后再试')
        return
      }
      if (kind === 'like') {
        setLiked(data?.liked === true)
        if (typeof data?.count === 'number') setLikeCount(data.count)
      } else {
        setFollowing(data?.following === true)
      }
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="hc-blog-social">
      <button
        type="button"
        className={liked ? 'hc-blog-social-btn hc-blog-social-on' : 'hc-blog-social-btn'}
        disabled={busy !== ''}
        onClick={() => void react('like')}
      >
        {liked ? '♥' : '♡'} {likeCount}
      </button>
      {canFollow ? (
        <button
          type="button"
          className={following ? 'hc-blog-social-btn hc-blog-social-on' : 'hc-blog-social-btn'}
          disabled={busy !== ''}
          onClick={() => void react('follow')}
          title="关注这篇文章，作者更新时更容易看到"
        >
          {following ? '★ 已关注' : '☆ 关注'}
        </button>
      ) : null}
      {error ? <span className="hc-error">{error}</span> : null}
    </div>
  )
}

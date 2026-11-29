'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { BlogDestination, PersonalBlogPost } from '@/lib/personal-content'

const VISIBILITY_LABEL: Record<string, string> = {
  members: '成员可见',
  public: '公开',
}

function dateText(ts: number): string {
  return new Date(ts).toLocaleString()
}

/**
 * The concise move channel. A row arms on the first click and moves on the second, so a
 * stray click cannot relocate a post; destinations exclude the post's current space.
 */
export function PersonalContentList({
  posts,
  destinations,
}: {
  posts: PersonalBlogPost[]
  destinations: BlogDestination[]
}) {
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [armed, setArmed] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const timer = useRef<number | null>(null)
  const router = useRouter()

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])

  function arm(postId: string) {
    setArmed(postId)
    setMessage('')
    setError('')
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setArmed(null), 5000)
  }

  async function move(post: PersonalBlogPost, destination: BlogDestination) {
    if (busy) return
    setBusy(post.id)
    setError('')
    setMessage('')
    try {
      const res = await fetch('/api/content/move', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fromSpaceId: post.spaceId,
          contentId: post.id,
          toSpaceId: destination.id,
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: unknown } | null
        setError(
          typeof data?.message === 'string' && data.message ? data.message : '搬家失败，请稍后再试',
        )
        return
      }
      const data = (await res.json().catch(() => null)) as {
        destination?: { name?: string; href?: string }
      } | null
      setMessage(`已搬到「${data?.destination?.name ?? destination.name}」`)
      setArmed(null)
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(null)
    }
  }

  if (posts.length === 0) {
    return <p className="hc-empty-line">你还没有写过博客。</p>
  }

  return (
    <div className="hc-personal-content">
      {message ? (
        <p className="hc-hint" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="hc-error" role="alert">
          {error}
        </p>
      ) : null}

      {posts.map((post) => {
        const options = destinations.filter((destination) => destination.id !== post.spaceId)
        const selectedId =
          selected[post.id] && options.some((option) => option.id === selected[post.id])
            ? selected[post.id]
            : (options[0]?.id ?? '')
        const destination = options.find((option) => option.id === selectedId)
        return (
          <article key={`${post.spaceId}:${post.id}`} className="hc-card hc-personal-content-row">
            <header className="hc-personal-content-head">
              <Link className="hc-personal-content-title" href={post.href}>
                {post.title ?? post.excerpt}
              </Link>
              <span className="hc-hint">
                {post.spaceName} · {post.spaceKind === 'home' ? '家' : '社区'} ·{' '}
                {VISIBILITY_LABEL[post.visibility] ?? post.visibility}
              </span>
            </header>
            {post.title ? <p className="hc-personal-content-excerpt">{post.excerpt}</p> : null}
            <p className="hc-hint" suppressHydrationWarning>
              {dateText(post.createdAt)}
            </p>
            {options.length === 0 ? (
              <p className="hc-hint">没有可搬去的目标：家或社区需要启用博客。</p>
            ) : (
              <div className="hc-personal-content-actions">
                <select
                  className="hc-input"
                  value={selectedId}
                  aria-label={`${post.title ?? '这篇博客'} 搬到哪里`}
                  onChange={(event) =>
                    setSelected((current) => ({ ...current, [post.id]: event.target.value }))
                  }
                >
                  {options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                      {option.kind === 'home' ? '（家）' : ''}
                    </option>
                  ))}
                </select>
                <button
                  className={armed === post.id ? 'hc-button hc-button-confirm' : 'hc-button'}
                  type="button"
                  disabled={busy === post.id || !destination}
                  onClick={() => {
                    if (!destination) return
                    if (armed === post.id) {
                      void move(post, destination)
                    } else {
                      arm(post.id)
                    }
                  }}
                >
                  {busy === post.id
                    ? '搬家中…'
                    : armed === post.id
                      ? `确认搬到「${destination?.name ?? ''}」`
                      : '搬到…'}
                </button>
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}

'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

const MAX_MEDIA = 9
// Mirrors `MAX_BODY_LENGTH` in lib/content.ts — the server caps UTF-8 BYTES, so a
// character-count check (textarea maxLength) would let CJK text through and 400.
const MAX_BODY_BYTES = 100_000
const ANONYMITY_PROMISE = '社区成员不会看到你的名字；站点管理保留最终查看权。'

// Same shape the POST route enforces (`MEDIA_URL_RE`). The server stays the authority;
// this only stops a foreign or hand-crafted URL from reaching an <img src>.
const MEDIA_URL_RE = /^\/api\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[a-f0-9-]+\.(png|jpg|webp|gif)$/i

/** Only media this community's own upload route served. */
export function isLocalMedia(url: unknown, spaceId: string): url is string {
  if (typeof url !== 'string') return false
  const match = MEDIA_URL_RE.exec(url)
  return match !== null && match[1].toLowerCase() === spaceId.toLowerCase()
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

export function FeedComposer({
  spaceId,
  supportsAnonymous,
  supportsPublic,
}: {
  spaceId: string
  supportsAnonymous: boolean
  /** Only a public community can publish items into 探索. */
  supportsPublic: boolean
}) {
  const [body, setBody] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [shared, setShared] = useState(false)
  const [media, setMedia] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  // Measured in UTF-8 bytes, matching the server's `Buffer.byteLength` cap.
  const bodyBytes = byteLength(body)
  const tooLong = bodyBytes > MAX_BODY_BYTES

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return
    setError('')
    const remaining = MAX_MEDIA - media.length
    const chosen = Array.from(files).slice(0, Math.max(remaining, 0))
    if (chosen.length < files.length) setError(`最多 ${MAX_MEDIA} 张图片`)
    const urls: string[] = []
    for (const file of chosen) {
      const form = new FormData()
      form.append('file', file)
      try {
        const res = await fetch(`/api/communities/${spaceId}/media`, { method: 'POST', body: form })
        if (!res.ok) {
          setError('图片上传失败')
          continue
        }
        const data = (await res.json()) as { url?: string }
        if (isLocalMedia(data.url, spaceId)) urls.push(data.url)
      } catch {
        setError('图片上传失败')
      }
    }
    if (urls.length > 0) setMedia((current) => [...current, ...urls].slice(0, MAX_MEDIA))
    // Reset the picker so re-selecting the same file fires `change` again.
    if (fileRef.current) fileRef.current.value = ''
  }

  async function submit() {
    if (busy || !body.trim() || tooLong) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${spaceId}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          body,
          anonymous,
          media,
          // Anonymous content is never public; the server clamps it too.
          visibility: shared && !anonymous ? 'public' : 'members',
        }),
      })
      if (!res.ok) {
        setError(
          res.status === 400 ? '发布失败：内容或附件不合规' : '发布失败，请稍后再试',
        )
        return
      }
      setBody('')
      setAnonymous(false)
      setShared(false)
      setMedia([])
      router.refresh()
    } catch {
      setError('发布失败，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="hc-card hc-composer">
      <textarea
        className="hc-textarea"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="说点什么…"
        rows={3}
      />
      {media.length > 0 ? (
        <div className="hc-post-media">
          {media.map((url) => (
            <span key={url} className="hc-media-chip">
              <img src={url} alt="" className="hc-post-image" loading="lazy" data-hc-lightbox />
              <button
                type="button"
                className="hc-media-remove"
                aria-label="移除图片"
                onClick={() => setMedia((current) => current.filter((item) => item !== url))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="hc-composer-row">
        <label className="hc-checkbox hc-file-label">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            className="hc-file-input"
            onChange={(event) => upload(event.target.files)}
          />
          图片
        </label>
        {supportsAnonymous ? (
          <label className="hc-checkbox">
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(event) => {
                const next = event.target.checked
                setAnonymous(next)
                if (next) setShared(false)
              }}
            />
            匿名发布
          </label>
        ) : null}
        {supportsPublic ? (
          <label className="hc-checkbox">
            <input
              type="checkbox"
              checked={shared}
              disabled={anonymous}
              onChange={(event) => setShared(event.target.checked)}
            />
            公开到探索
          </label>
        ) : null}
        <button className="hc-button" onClick={submit} disabled={busy || !body.trim() || tooLong}>
          {busy ? '发布中…' : '发布'}
        </button>
      </div>
      {supportsAnonymous ? (
        <p className={anonymous ? 'hc-hint hc-hint-strong' : 'hc-hint'}>{ANONYMITY_PROMISE}</p>
      ) : null}
      {supportsPublic && shared ? (
        <p className="hc-hint">这条内容会出现在「探索」，未注册用户也能看到。</p>
      ) : null}
      {tooLong ? <p className="hc-error">内容过长（超过 100KB）</p> : null}
      {error ? <p className="hc-error">{error}</p> : null}
    </section>
  )
}

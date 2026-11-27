'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

const MAX_MEDIA = 9
const ANONYMITY_PROMISE = '社区成员不会看到你的名字；站点管理保留最终查看权。'

/** Only media the app served itself. A foreign or data URL is never rendered. */
export function isLocalMedia(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith('/api/media/')
}

export function FeedComposer({
  communityId,
  supportsAnonymous,
}: {
  communityId: string
  supportsAnonymous: boolean
}) {
  const [body, setBody] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [media, setMedia] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const router = useRouter()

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
        const res = await fetch(`/api/communities/${communityId}/media`, { method: 'POST', body: form })
        if (!res.ok) {
          setError('图片上传失败')
          continue
        }
        const data = (await res.json()) as { url?: string }
        if (isLocalMedia(data.url)) urls.push(data.url)
      } catch {
        setError('图片上传失败')
      }
    }
    if (urls.length > 0) setMedia((current) => [...current, ...urls].slice(0, MAX_MEDIA))
    // Reset the picker so re-selecting the same file fires `change` again.
    if (fileRef.current) fileRef.current.value = ''
  }

  async function submit() {
    if (busy || !body.trim()) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${communityId}/content/feed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body, anonymous, media }),
      })
      if (!res.ok) {
        setError(
          res.status === 400 ? '发布失败：内容或附件不合规' : '发布失败，请稍后再试',
        )
        return
      }
      setBody('')
      setAnonymous(false)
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
        maxLength={100000}
      />
      {media.length > 0 ? (
        <div className="hc-post-media">
          {media.map((url) => (
            <span key={url} className="hc-media-chip">
              <img src={url} alt="" className="hc-post-image" loading="lazy" />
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
              onChange={(event) => setAnonymous(event.target.checked)}
            />
            匿名发布
          </label>
        ) : null}
        <button className="hc-button" onClick={submit} disabled={busy || !body.trim()}>
          {busy ? '发布中…' : '发布'}
        </button>
      </div>
      {supportsAnonymous ? (
        <p className={anonymous ? 'hc-hint hc-hint-strong' : 'hc-hint'}>{ANONYMITY_PROMISE}</p>
      ) : null}
      {error ? <p className="hc-error">{error}</p> : null}
    </section>
  )
}

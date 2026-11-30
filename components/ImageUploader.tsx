'use client'

import { useRef, useState } from 'react'
import { isLocalMedia } from './FeedComposer'
import { compressContentImage } from '@/lib/image-compress'

/** Small media picker shared by Q&A ask/answer (community media route). */
export function ImageUploader({
  spaceId,
  media,
  onChange,
  max = 3,
}: {
  spaceId: string
  media: string[]
  onChange: (next: string[]) => void
  max?: number
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return
    setError('')
    setBusy(true)
    const remaining = max - media.length
    const chosen = Array.from(files).slice(0, Math.max(remaining, 0))
    if (chosen.length < files.length) setError(`最多 ${max} 张图片`)
    const urls: string[] = []
    for (const file of chosen) {
      let prepared: File
      try {
        prepared = await compressContentImage(file)
      } catch (cause) {
        setError((cause as Error).message === 'too_large' ? '图片太大，换一张试试' : '有图片处理失败，换一张试试')
        continue
      }
      const form = new FormData()
      form.append('file', prepared)
      try {
        const res = await fetch(`/api/communities/${spaceId}/media`, { method: 'POST', body: form })
        if (!res.ok) {
          setError('图片上传失败')
          continue
        }
        const data = (await res.json()) as { url?: unknown }
        if (isLocalMedia(data.url, spaceId)) urls.push(data.url)
      } catch {
        setError('图片上传失败')
      }
    }
    if (urls.length > 0) onChange([...media, ...urls].slice(0, max))
    setBusy(false)
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <div className="hc-image-uploader">
      {media.length > 0 ? (
        <div className="hc-image-uploader-list">
          {media.map((url) => (
            <span key={url} className="hc-image-uploader-item">
              <img src={url} alt="" />
              <button
                type="button"
                aria-label="移除图片"
                onClick={() => onChange(media.filter((item) => item !== url))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="hc-image-uploader-foot">
        <button
          type="button"
          className="hc-text-button"
          disabled={busy || media.length >= max}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? '上传中…' : `添加图片（${media.length}/${max}）`}
        </button>
        {error ? <span className="hc-error">{error}</span> : null}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        hidden
        onChange={(event) => void upload(event.target.files)}
      />
    </div>
  )
}

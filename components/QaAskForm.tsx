'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { QA_CATEGORIES, QA_DEFAULT_CATEGORY } from '@/lib/qa-categories'
import { ImageUploader } from './ImageUploader'

const ANONYMITY_PROMISE = '社区成员不会看到你的名字；站点管理保留最终查看权。'
const MAX_TITLE = 120

export function QaAskForm({
  spaceId,
  slug,
  supportsPublic,
}: {
  spaceId: string
  slug: string
  supportsPublic: boolean
}) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [category, setCategory] = useState(QA_DEFAULT_CATEGORY)
  const [media, setMedia] = useState<string[]>([])
  const [shared, setShared] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function submit() {
    if (busy || !title.trim() || !body.trim()) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${spaceId}/content/qa`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title,
          body,
          anonymous,
          category,
          media,
          visibility: shared && !anonymous ? 'public' : 'members',
        }),
      })
      if (!res.ok) {
        setError(res.status === 400 ? '发布失败：标题或正文不合规' : '发布失败，请稍后再试')
        return
      }
      const data = (await res.json().catch(() => null)) as { item?: { id?: string } } | null
      setMedia([])
      const id = data?.item?.id
      router.push(id ? `/c/${slug}/qa/${id}` : `/c/${slug}/qa`)
      router.refresh()
    } catch {
      setError('发布失败，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="hc-card hc-qa-ask">
      <input
        className="hc-qa-ask-title"
        value={title}
        onChange={(event) => setTitle(event.target.value.slice(0, MAX_TITLE))}
        placeholder="一句话说清你想问什么"
        aria-label="问题"
      />
      <textarea
        className="hc-qa-ask-body"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="背景、已经试过什么……"
        aria-label="补充"
      />
      <ImageUploader spaceId={spaceId} media={media} onChange={setMedia} />
      <div className="hc-qa-form-actions">
        <label className="hc-qa-form-category">
          分类
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            {QA_CATEGORIES.map((item) => (
              <option key={item.key} value={item.key}>{item.label}</option>
            ))}
          </select>
        </label>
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
          匿名提问
        </label>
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
        <button
          className="hc-qa-submit"
          type="button"
          onClick={submit}
          disabled={busy || !title.trim() || !body.trim()}
        >
          {busy ? '发布中…' : '发布问题'}
        </button>
      </div>
      {anonymous ? <p className="hc-hint hc-hint-strong">{ANONYMITY_PROMISE}</p> : null}
      {error ? <p className="hc-error">{error}</p> : null}
    </section>
  )
}

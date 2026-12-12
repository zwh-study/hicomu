'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ImageUploader } from './ImageUploader'

const ANONYMITY_PROMISE = '社区成员不会看到你的名字；站点管理保留最终查看权。'

export function QaAnswerForm({ spaceId, questionId }: { spaceId: string; questionId: string }) {
  const [body, setBody] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [media, setMedia] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function submit() {
    if (busy || !body.trim()) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${spaceId}/qa/answers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionId, body, anonymous, media }),
      })
      if (!res.ok) {
        setError(res.status === 404 ? '这个问题的回答入口已关闭' : '发布失败，请稍后再试')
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
    <div className="hc-qa-answer-form">
      <textarea
        className="hc-textarea hc-qa-textarea"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="写下你的回答…"
        rows={4}
      />
      <ImageUploader spaceId={spaceId} media={media} onChange={setMedia} />
      <div className="hc-qa-form-actions">
        <label className="hc-checkbox">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(event) => setAnonymous(event.target.checked)}
          />
          匿名回答
        </label>
        <button
          className="hc-qa-submit hc-qa-submit-answer"
          type="button"
          onClick={submit}
          disabled={busy || !body.trim()}
        >
          {busy ? '发布中…' : '发布回答'}
        </button>
      </div>
      {anonymous ? <p className="hc-hint hc-hint-strong">{ANONYMITY_PROMISE}</p> : null}
      {error ? <p className="hc-error">{error}</p> : null}
    </div>
  )
}

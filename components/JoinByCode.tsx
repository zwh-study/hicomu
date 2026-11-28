'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'

/** The API answers `{error, message}`; `message` is the readable text. */
async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
  } catch {
    // Non-JSON body — keep the fallback.
  }
  return fallback
}

/**
 * The missing half of "创建或加入社区": type a code, and the page walks you to the
 * community it opens. Before this the only way in was a link that already carried the
 * code, which meant someone had to send you the full URL by hand.
 *
 * Two steps, deliberately separate: resolving the code reveals which community it
 * belongs to, and only then does the join card's normal POST run. Merging them would
 * mean a typo immediately burned a use.
 */
export function JoinByCode({ initialCode = '' }: { initialCode?: string }) {
  const [code, setCode] = useState(initialCode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = code.trim()
    if (busy || !trimmed) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/join-lookup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      })
      if (!res.ok) {
        setError(await errorText(res, '邀请码无效或已过期'))
        return
      }
      const data = (await res.json()) as { community?: { slug?: unknown } }
      const slug = typeof data.community?.slug === 'string' ? data.community.slug : ''
      if (!slug) {
        setError('邀请码无效或已过期')
        return
      }
      // Land on the community page with the code attached, which is exactly the shape
      // the private-community join rule already understands.
      router.push(`/c/${encodeURIComponent(slug)}?invite=${encodeURIComponent(trimmed)}`)
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="hc-card">
      <h2 className="hc-section-title">加入社区</h2>
      <form className="hc-form" onSubmit={submit}>
        <label className="hc-field">
          邀请码
          <input
            className="hc-input"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="输入社区邀请码"
            aria-label="社区邀请码"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={64}
          />
        </label>
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="hc-button" type="submit" disabled={busy || !code.trim()}>
          {busy ? '查找中…' : '查找并加入'}
        </button>
      </form>
    </section>
  )
}

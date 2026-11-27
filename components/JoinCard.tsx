'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * The join surface for an `unlisted` community. `initialCode` carries an `?invite=`
 * query value through so an invite link lands with the code already typed in.
 */
export function JoinCard({
  communityId,
  communityName,
  intro,
  initialCode = '',
  hint = '这个社区未公开，需要邀请码才能加入。',
}: {
  communityId: string
  communityName: string
  intro?: string
  initialCode?: string
  hint?: string
}) {
  const [code, setCode] = useState(initialCode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function join(event: React.FormEvent) {
    event.preventDefault()
    if (busy || !code.trim()) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${communityId}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      })
      if (res.ok) {
        router.refresh()
        return
      }
      // 409 has two meanings: already a member (just re-render the page) or a community
      // with no join plugin (nothing to retry). Only the former deserves a refresh.
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (data?.error === 'already_member') {
        router.refresh()
        return
      }
      setError(data?.error === 'no_join_plugin' ? '这个社区暂不支持加入。' : '邀请码无效')
    } catch {
      setError('加入失败，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="hc-card hc-join">
      <h1>{communityName}</h1>
      {intro ? <p className="hc-join-intro">{intro}</p> : null}
      <p className="hc-hint">{hint}</p>
      <form className="hc-join-form" onSubmit={join}>
        <input
          className="hc-input"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="输入邀请码"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <button className="hc-button" type="submit" disabled={busy || !code.trim()}>
          {busy ? '加入中…' : '加入'}
        </button>
      </form>
      {error ? <p className="hc-error">{error}</p> : null}
    </section>
  )
}

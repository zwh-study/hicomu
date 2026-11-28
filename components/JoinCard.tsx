'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export type JoinMode = 'invite-code' | 'join-request' | 'open-join' | 'none'

/**
 * The join surface shared by every join plugin. The mode is resolved on the server from
 * the space manifest; this component only renders the matching form and posts to the
 * same `/join` route — the server decides which plugin evaluates it.
 */
export function JoinCard({
  spaceId,
  communityName,
  intro,
  mode = 'invite-code',
  initialCode = '',
  hint = '这个社区未公开，需要邀请码才能加入。',
}: {
  spaceId: string
  communityName: string
  intro?: string
  mode?: JoinMode
  initialCode?: string
  hint?: string
}) {
  const [code, setCode] = useState(initialCode)
  const [message, setMessage] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  const canSubmit =
    mode === 'open-join' || (mode === 'invite-code' ? Boolean(code.trim()) : true)

  async function join(event: React.FormEvent) {
    event.preventDefault()
    if (busy || !canSubmit || mode === 'none') return
    setError('')
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${spaceId}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          mode === 'invite-code'
            ? { code: code.trim() }
            : mode === 'join-request'
              ? { message }
              : {},
        ),
      })
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as { status?: string } | null
        if (data?.status === 'pending') {
          setSubmitted(true)
          return
        }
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
      if (data?.error === 'no_join_plugin') {
        setError('这个社区暂不支持加入。')
      } else if (data?.error === 'invalid_invite') {
        setError('邀请码无效')
      } else if (data?.error === 'request_decided') {
        setError('这条申请已经处理过了。')
      } else {
        setError('加入失败，请稍后再试')
      }
    } catch {
      setError('加入失败，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  const label =
    mode === 'invite-code' ? '加入' : mode === 'join-request' ? '申请加入' : mode === 'open-join' ? '加入社区' : ''

  return (
    <section className="hc-card hc-join">
      <h1>{communityName}</h1>
      {intro ? <p className="hc-join-intro">{intro}</p> : null}
      <p className="hc-hint">
        {mode === 'invite-code'
          ? hint
          : mode === 'join-request'
            ? '提交申请后，站长或管理员会处理。'
            : mode === 'open-join'
              ? '这个社区开放加入，点一下即可进入。'
              : '这个社区暂不支持加入。'}
      </p>

      {submitted ? (
        <p className="hc-hint hc-hint-strong" role="status">
          申请已提交，等待站长或管理员处理。
        </p>
      ) : mode === 'none' ? null : (
        <form className="hc-join-form" onSubmit={join}>
          {mode === 'invite-code' ? (
            <input
              className="hc-input"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="输入邀请码"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          ) : null}
          {mode === 'join-request' ? (
            <textarea
              className="hc-textarea"
              value={message}
              onChange={(event) => setMessage(event.target.value.slice(0, 300))}
              placeholder="简单说说为什么想加入（可选）"
              rows={3}
            />
          ) : null}
          <button className="hc-button" type="submit" disabled={busy || !canSubmit}>
            {busy ? '处理中…' : label}
          </button>
        </form>
      )}

      {error ? <p className="hc-error">{error}</p> : null}
    </section>
  )
}

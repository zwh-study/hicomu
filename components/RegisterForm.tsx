'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

/** The API answers `{error, message}`; `message` is the readable text, never the code. */
async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
  } catch {
    // Non-JSON body — keep the fallback.
  }
  return fallback
}

// Mirrors `lib/users.ts`; the server stays the authority.
const USERNAME_RE = /^[a-z0-9_]{3,24}$/

export function RegisterForm() {
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [invite, setInvite] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  const filled = username.trim() !== '' && password !== '' && invite.trim() !== ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !filled) return
    // Catch the two rules we can quote precisely; anything else is the server's word.
    if (!USERNAME_RE.test(username.trim())) {
      setError('用户名需为 3-24 位小写字母、数字或下划线')
      return
    }
    if (password.length < 8) {
      setError('密码至少 8 位')
      return
    }
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          displayName: displayName.trim(),
          password,
          invite: invite.trim(),
        }),
      })
      if (!res.ok) {
        // `invalid_invite` / `username_taken` / `invalid_input` all arrive with Chinese text.
        setError(await errorText(res, '注册失败，请稍后再试'))
        return
      }
      router.push('/communities')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="hc-card">
      <h1>注册</h1>
      <form className="hc-form" onSubmit={submit}>
        <label className="hc-field">
          站点邀请码
          <input
            className="hc-input"
            value={invite}
            onChange={(event) => setInvite(event.target.value)}
            placeholder="站点邀请码（向站长索取）"
            aria-label="站点邀请码"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <label className="hc-field">
          username
          <input
            className="hc-input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="3-24 位小写字母/数字/下划线"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={24}
          />
        </label>
        <label className="hc-field">
          显示名
          <input
            className="hc-input"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="别人看到的名字（可留空）"
            maxLength={32}
          />
        </label>
        <label className="hc-field">
          密码
          <input
            className="hc-input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="至少 8 位"
            autoComplete="new-password"
          />
        </label>
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="hc-button" type="submit" disabled={busy || !filled}>
          {busy ? '注册中…' : '注册'}
        </button>
      </form>
      <p className="hc-hint">
        已有账号？
        <Link className="hc-link" href="/login">
          登录
        </Link>
      </p>
    </section>
  )
}

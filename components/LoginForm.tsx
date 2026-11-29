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
    // Non-JSON body (proxy page, dropped connection) — keep the fallback.
  }
  return fallback
}

export function LoginForm() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !username.trim() || !password) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      })
      if (!res.ok) {
        // Keep both fields so a retry does not lose what was typed.
        setError(await errorText(res, '登录失败，请稍后再试'))
        return
      }
      // `/communities` redirects to the remembered community or the first one.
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
      <h1>登录 HiComu</h1>
      <form className="hc-form" onSubmit={submit}>
        <input
          className="hc-input"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="HC号或用户名"
          aria-label="HC号或用户名"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
        <input
          className="hc-input"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="密码"
          aria-label="密码"
          autoComplete="current-password"
        />
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="hc-button" type="submit" disabled={busy || !username.trim() || !password}>
          {busy ? '登录中…' : '登录'}
        </button>
      </form>
      <p className="hc-hint">HC号和用户名都可以登录。</p>
      <p className="hc-hint">
        还没有账号？
        <Link className="hc-link" href="/register">
          用邀请码注册
        </Link>
      </p>
      <p className="hc-hint">
        先不登录？
        <Link className="hc-link" href="/explore">
          逛逛公开内容
        </Link>
      </p>
    </section>
  )
}

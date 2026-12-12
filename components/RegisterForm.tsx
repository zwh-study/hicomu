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
  const [confirm, setConfirm] = useState('')
  const [invite, setInvite] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  const filled = username.trim() !== '' && password !== '' && confirm !== '' && invite.trim() !== ''
  const mismatch = confirm !== '' && password !== confirm

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !filled) return
    // Catch the rules we can quote precisely; anything else is the server's word.
    if (!USERNAME_RE.test(username.trim())) {
      setError('HC号需为 3-24 位小写字母、数字或下划线')
      return
    }
    if (password.length < 8) {
      setError('密码至少 8 位')
      return
    }
    // Checked here, BEFORE the request: a typo must not burn the single-use invite.
    if (password !== confirm) {
      setError('两次输入的密码不一致')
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
      <h1>注册 HiComu</h1>
      <form className="hc-form" onSubmit={submit}>
        <label className="hc-field">
          站点邀请码
          <input
            className="hc-input"
            value={invite}
            onChange={(event) => setInvite(event.target.value)}
            placeholder="请输入站点邀请码"
            aria-label="站点邀请码"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <label className="hc-field">
          账号 ID（HC号）
          <input
            className="hc-input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="3-24 位小写字母、数字或下划线"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={24}
          />
        </label>
        <label className="hc-field">
          昵称
          <input
            className="hc-input"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="别人看到的名字（可留空，默认同 HC号）"
            maxLength={32}
          />
        </label>
        <p className="hc-hint" style={{ marginTop: -2, marginBottom: 4 }}>
          HC号（账号 ID）与昵称均全站唯一，两者都可用于登录。
        </p>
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
        <label className="hc-field">
          再输一次密码
          <input
            className="hc-input"
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            placeholder="与上面一致"
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
          />
        </label>
        {mismatch ? <p className="hc-hint">两次输入的密码不一致</p> : null}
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
      <p className="hc-hint">
        先不注册？
        <Link className="hc-link" href="/explore">
          逛逛公开内容
        </Link>
      </p>
      <p className="hc-hint" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <Link className="hc-link" href="/terms">
          用户协议
        </Link>
        <Link className="hc-link" href="/privacy">
          隐私政策
        </Link>
        <Link className="hc-link" href="/contact">
          联系我们
        </Link>
      </p>
    </section>
  )
}

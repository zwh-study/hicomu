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

/**
 * The fields are intentionally uncontrolled and submit reads `FormData`.
 *
 * Mobile password managers / autofill can fill the DOM without firing React's
 * `onChange`, which left the previous controlled-state version empty and its button
 * permanently disabled even though the inputs visibly contained the credentials.
 *
 * The form also carries a real `action`/`method`: if hydration never happens (old phone
 * WebView, blocked bundle, tap before React attaches), the browser submits natively to
 * the server fallback and gets a session cookie instead of a wiped page.
 */
export function LoginForm({
  initialError = '',
  initialUsername = '',
}: {
  initialError?: string
  initialUsername?: string
}) {
  const [error, setError] = useState(initialError)
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const username = String(data.get('username') ?? '').trim()
    const password = String(data.get('password') ?? '')
    if (!username || !password) {
      setError('请输入 HC号和密码')
      return
    }
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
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
      {/* With JS the handler above runs and this action is ignored. Without hydration the
          browser posts here natively, so login still works and the password stays out of
          the URL. */}
      <form className="hc-form" action="/api/auth/login/form" method="post" onSubmit={submit}>
        <input
          className="hc-input"
          name="username"
          defaultValue={initialUsername}
          placeholder="账号 ID（HC号）或昵称"
          aria-label="账号 ID（HC号）或昵称"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
        <input
          className="hc-input"
          name="password"
          type="password"
          placeholder="密码"
          aria-label="密码"
          autoComplete="current-password"
        />
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="hc-button" type="submit" disabled={busy}>
          {busy ? '登录中…' : '登录'}
        </button>
      </form>
      <p className="hc-hint">支持使用账号 ID（HC号）或昵称登录。</p>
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
      <p className="hc-hint">
        Android 用户？
        <a className="hc-link" href="/hicomu.apk" download="HiComu.apk">
          下载客户端（APK）
        </a>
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

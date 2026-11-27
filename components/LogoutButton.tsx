'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Logout must be a POST: `/api/auth/logout` asserts same-origin and the session cookie is
 * HttpOnly, so a plain link (or JS clearing the cookie) cannot work. `router.refresh()`
 * after the push drops the cached server tree for the signed-in shell.
 */
export function LogoutButton() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const router = useRouter()

  async function logout() {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' })
      if (!res.ok) {
        setError('退出失败，请稍后再试')
        setBusy(false)
        return
      }
      router.push('/login')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
      setBusy(false)
    }
  }

  return (
    <>
      <button className="hc-text-button hc-logout" type="button" onClick={logout} disabled={busy}>
        {busy ? '退出中…' : '退出登录'}
      </button>
      {error ? (
        <p className="hc-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  )
}

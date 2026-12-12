'use client'

import { useState } from 'react'
import { writeNavDepth } from '@/lib/nav-depth'

/**
 * Logout must be a POST: `/api/auth/logout` asserts same-origin and the session cookie is
 * HttpOnly, so a plain link (or JS clearing the cookie) cannot work.
 *
 * The redirect is a full document load, not `router.push`: after the cookie is cleared,
 * the App Router can still hold the signed-in tree and race the navigation, which once
 * landed people on the homepage instead of `/login`. A hard replace also keeps Back from
 * returning to a stale signed-in page.
 */
export function LogoutButton() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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
      // A new session must start at depth 0, otherwise the first Back in the next
      // login tries to pop into the pre-logout pages.
      writeNavDepth(0)
      window.location.replace('/login')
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

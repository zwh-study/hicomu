'use client'

import { useState } from 'react'
import type { SiteInvite } from '@/lib/types'

interface InviteState {
  limit: number
  used: number
  remaining: number
  monthStart: number
}

/** UTC date, formatted by hand so server and client HTML never disagree. */
function shortDate(ts: number): string {
  const date = new Date(ts)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

function inviteStatus(invite: SiteInvite, now: number): string {
  if (invite.uses >= invite.maxUses) return '已用完'
  if (invite.expiresAt <= now) return '已过期'
  return '可用'
}

function expiryLabel(invite: SiteInvite, now: number): string {
  if (invite.expiresAt - now > 50 * 365 * 24 * 60 * 60 * 1000) return '长期有效'
  return `${shortDate(invite.expiresAt)} 到期`
}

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
 * The personal invite shelf: five registration codes per calendar month. The server
 * returns only this user's own codes; the browser never sees other people's codes.
 */
export function MyInvites({
  initialInvites,
  initialState,
  now,
}: {
  initialInvites: SiteInvite[]
  initialState: InviteState
  now: number
}) {
  const [invites, setInvites] = useState(initialInvites)
  const [state, setState] = useState(initialState)
  const [minted, setMinted] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function generate() {
    if (busy || state.remaining <= 0) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const res = await fetch('/api/my-invites', { method: 'POST' })
      if (!res.ok) {
        setError(await errorText(res, '生成失败，请稍后再试'))
        return
      }
      const data = (await res.json()) as {
        invite: SiteInvite
        invites: SiteInvite[]
        state: InviteState
      }
      setInvites(data.invites)
      setState(data.state)
      setMinted(data.invite.code)
      setMessage(`已生成邀请码 ${data.invite.code}`)
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  async function copy(code: string) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(code)
      } else {
        const area = document.createElement('textarea')
        area.value = code
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        document.body.removeChild(area)
      }
      setMessage(`已复制 ${code}`)
      setError('')
    } catch {
      setError('复制失败，请手动选中邀请码')
    }
  }

  return (
    <section className="hc-settings">
      <section className="hc-card">
        <h2 className="hc-section-title">站点邀请码</h2>
        <p className="hc-hint">
          注册新账号时填写。每个账号每月可生成 {state.limit} 个，30 天有效、1 次使用。
        </p>
        <p className="hc-hint">
          本月已生成 {state.used}/{state.limit} 个，还可以生成 {state.remaining} 个。
        </p>
        <button
          className="hc-button"
          type="button"
          disabled={busy || state.remaining <= 0}
          onClick={() => void generate()}
        >
          {busy
            ? '生成中…'
            : state.remaining > 0
              ? '生成邀请码'
              : '本月已领完'}
        </button>
        {minted ? <p className="hc-code">{minted}</p> : null}
        {message ? (
          <p className="hc-hint" role="status">
            {message}
          </p>
        ) : null}
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">我生成的邀请码</h2>
        {invites.length === 0 ? (
          <p className="hc-hint">还没有邀请码。生成后发给朋友注册吧。</p>
        ) : (
          <ul className="hc-plain-list hc-settings-scroll">
            {invites.map((invite) => (
              <li key={invite.code} className="hc-invite-row">
                <span className="hc-invite-code">{invite.code}</span>
                <span className="hc-invite-meta">
                  {inviteStatus(invite, now)} · {invite.uses}/{invite.maxUses} 次 ·{' '}
                  {expiryLabel(invite, now)}
                </span>
                <button
                  className="hc-text-button"
                  type="button"
                  onClick={() => void copy(invite.code)}
                >
                  复制
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  )
}

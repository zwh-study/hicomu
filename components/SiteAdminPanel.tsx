'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import type { SiteInvite, SiteRole } from '@/lib/types'

type AdminRow = { username: string; displayName: string; siteRole: SiteRole }

function roleLabel(role: SiteRole): string {
  if (role === 'owner') return '站长'
  if (role === 'admin') return '管理员'
  return '成员'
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

/** Migrated HC codes never expire; showing "2126 到期" would look like a bug. */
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
 * Site invite codes (owner + admins) and admin management (owner only).
 *
 * The codes are registration secrets. They only reach this component through the gated
 * server page / API, never through a public route.
 */
export function SiteAdminPanel({
  viewer,
  initialInvites,
  initialAdmins,
  now,
}: {
  viewer: { username: string; displayName: string; siteRole: SiteRole }
  initialInvites: SiteInvite[]
  initialAdmins: AdminRow[]
  now: number
}) {
  const [invites, setInvites] = useState(initialInvites)
  const [admins, setAdmins] = useState(initialAdmins)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [minted, setMinted] = useState('')
  const [promoteName, setPromoteName] = useState('')
  const [confirmDemote, setConfirmDemote] = useState('')
  const router = useRouter()

  const owner = admins.find((admin) => admin.siteRole === 'owner')
  const available = invites.filter((invite) => inviteStatus(invite, now) === '可用').length

  async function generate() {
    if (busy) return
    setBusy('mint')
    setError('')
    setMessage('')
    try {
      const res = await fetch('/api/site-invites', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      })
      if (!res.ok) {
        setError(await errorText(res, '生成失败'))
        return
      }
      const data = (await res.json()) as { code: string; invites: SiteInvite[] }
      setInvites(data.invites)
      setMinted(data.code)
      setMessage(`已生成邀请码 ${data.code}`)
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  async function copy(code: string) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(code)
      } else {
        // Plain-HTTP LAN previews do not expose the Clipboard API. A hidden textarea
        // with execCommand still copies, and the code is visible if even that fails.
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

  async function loadAdmins(): Promise<void> {
    const res = await fetch('/api/site/admins', { cache: 'no-store' })
    if (!res.ok) {
      setError(await errorText(res, '加载管理员失败'))
      return
    }
    const data = (await res.json()) as { admins: AdminRow[] }
    setAdmins(data.admins)
  }

  async function changeRole(username: string, role: 'admin' | 'user'): Promise<boolean> {
    if (busy) return false
    setBusy(`role:${username}`)
    setError('')
    setMessage('')
    try {
      const res = await fetch('/api/site/admins', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, role }),
      })
      if (!res.ok) {
        setError(await errorText(res, '修改失败'))
        return false
      }
      await loadAdmins()
      setMessage(role === 'admin' ? `已把 ${username} 设为管理员` : `已取消 ${username} 的管理员`)
      router.refresh()
      return true
    } catch {
      setError('网络异常，请稍后再试')
      return false
    } finally {
      setBusy('')
    }
  }

  async function promote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const username = promoteName.trim()
    if (!username) {
      setError('请输入对方的 HC号')
      return
    }
    if (await changeRole(username, 'admin')) setPromoteName('')
  }

  return (
    <section className="hc-settings">
      {error ? (
        <p className="hc-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="hc-hint" role="status">
          {message}
        </p>
      ) : null}

      <section className="hc-card" id="site-invites">
        <h2 className="hc-section-title">站点邀请码</h2>
        <p className="hc-hint">
          注册新账号时要用站点邀请码；站长和管理员都可以生成。默认 1 次使用、7 天有效。
        </p>
        <button className="hc-button" type="button" disabled={busy === 'mint'} onClick={() => void generate()}>
          {busy === 'mint' ? '生成中…' : '生成邀请码'}
        </button>
        {minted ? <p className="hc-code">{minted}</p> : null}
        <p className="hc-hint">
          共 {invites.length} 个，可用 {available} 个。
        </p>
        {invites.length === 0 ? (
          <p className="hc-hint">还没有站点邀请码。</p>
        ) : (
          <ul className="hc-plain-list hc-settings-scroll">
            {invites.map((invite) => (
              <li key={invite.code} className="hc-invite-row">
                <span className="hc-invite-code">{invite.code}</span>
                <span className="hc-invite-meta">
                  {inviteStatus(invite, now)} · {invite.uses}/{invite.maxUses} 次 ·{' '}
                  {expiryLabel(invite, now)}
                </span>
                <button className="hc-text-button" type="button" onClick={() => void copy(invite.code)}>
                  复制
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">站点管理员</h2>
        <p className="hc-hint">
          站长：{owner?.displayName ?? '—'}
          {owner ? `（${owner.username}）` : ''}。
          {viewer.siteRole === 'owner' ? '你可以任免管理员。' : '只有站长可以任免管理员。'}
        </p>
        <ul className="hc-plain-list hc-settings-scroll">
          {admins.map((admin) => (
            <li key={admin.username} className="hc-member-row">
              <span className="hc-member-identity">
                <span className="hc-member-name">{admin.displayName}</span>
                <span className="hc-member-username">HC号：{admin.username}</span>
              </span>
              <span className="hc-member-role">{roleLabel(admin.siteRole)}</span>
              {viewer.siteRole === 'owner' && admin.siteRole === 'admin' ? (
                <button
                  className="hc-text-button"
                  type="button"
                  disabled={busy === `role:${admin.username}`}
                  onClick={() => {
                    if (confirmDemote !== admin.username) {
                      setConfirmDemote(admin.username)
                      return
                    }
                    setConfirmDemote('')
                    void changeRole(admin.username, 'user')
                  }}
                >
                  {confirmDemote === admin.username ? '再点一次确认' : '取消管理员'}
                </button>
              ) : null}
            </li>
          ))}
        </ul>

        {viewer.siteRole === 'owner' ? (
          <form className="hc-site-promote" onSubmit={(event) => void promote(event)}>
            <label className="hc-field">
              <span>设为管理员</span>
              <input
                className="hc-input"
                value={promoteName}
                onChange={(event) => setPromoteName(event.target.value)}
                placeholder="输入对方的 HC号"
                autoCapitalize="none"
                spellCheck={false}
              />
            </label>
            <button className="hc-button" type="submit" disabled={busy === 'role:' + promoteName.trim()}>
              设为管理员
            </button>
          </form>
        ) : null}
      </section>
    </section>
  )
}

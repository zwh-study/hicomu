'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type {
  Space,
  CommunityRole,
  InviteCode,
  JoinRequest,
  Membership,
  Report,
} from '@/lib/types'

type Member = Membership & { displayName: string }

/** One approved community plugin in the site library, merged with this space's install. */
export interface CommunityPluginRow {
  id: string
  name: string
  description: string
  version: string
  authorName: string
  originName: string
  installed: boolean
  enabled: boolean
  installedVersion: string
  updatable: boolean
}

/** The API answers `{error, message}`; `message` is already user-facing Chinese. */
async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
  } catch {
    // Non-JSON body — keep the fallback.
  }
  return fallback
}

function roleLabel(role: CommunityRole): string {
  if (role === 'owner') return '站长'
  if (role === 'admin') return '管理员'
  if (role === 'builder') return '共建'
  return '成员'
}

/** UTC date, formatted by hand: `toLocaleDateString` differs server- vs client-side and
 *  would hydrate-mismatch. A settings table only needs the day, not the exact moment. */
function shortDate(ts: number): string {
  const date = new Date(ts)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

/**
 * Two-step destructive button. The first click only arms it ("再点一次确认…"); the second
 * performs the action. It disarms itself after a few seconds so an abandoned confirm does
 * not linger, and never uses `window.confirm`.
 */
function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  busy = false,
}: {
  label: string
  confirmLabel: string
  onConfirm: () => void
  busy?: boolean
}) {
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), 5000)
    return () => window.clearTimeout(timer)
  }, [armed])

  return (
    <button
      type="button"
      className={armed ? 'hc-text-button hc-text-button-confirm' : 'hc-text-button'}
      disabled={busy}
      aria-live={armed ? 'polite' : undefined}
      onClick={() => {
        if (busy) return
        if (armed) {
          setArmed(false)
          onConfirm()
        } else {
          setArmed(true)
        }
      }}
    >
      {busy ? '处理中…' : armed ? confirmLabel : label}
    </button>
  )
}

/**
 * Space 管理后台. The page that mounts this is already owner/admin-only (anyone else
 * 404s), so invite codes never reach a member's browser. Site-level powers (unmask) are
 * deliberately absent — they live in the site API only.
 */
export function CommunitySettings({
  community,
  role,
  inviteCodes,
  joinPluginId,
  joinRequests,
  members,
  reports,
  siteAdmin,
  pluginLibrary,
}: {
  community: Space
  role: CommunityRole
  inviteCodes: InviteCode[]
  joinPluginId: string
  joinRequests: (JoinRequest & { displayName: string })[]
  members: Member[]
  reports: Report[]
  /** The viewer is also a site owner/admin: show the site-invite entry. */
  siteAdmin: boolean
  pluginLibrary: CommunityPluginRow[]
}) {
  const [name, setName] = useState(community.name)
  const [intro, setIntro] = useState(community.intro)
  const [visibility, setVisibility] = useState(community.visibility)
  const [invites, setInvites] = useState(inviteCodes)
  const [joinMode, setJoinMode] = useState(joinPluginId)
  const [requests, setRequests] = useState(joinRequests)
  const [library, setLibrary] = useState(pluginLibrary)
  const [minted, setMinted] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const router = useRouter()

  const isOwner = role === 'owner'

  function clearStatus() {
    setMessage('')
    setError('')
  }

  async function patch(url: string, body: unknown, okText: string): Promise<boolean> {
    clearStatus()
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        setError(await errorText(res, '操作失败，请稍后再试'))
        return false
      }
      setMessage(okText)
      return true
    } catch {
      setError('网络异常，请稍后再试')
      return false
    }
  }

  async function saveInfo() {
    const ok = await patch(
      `/api/communities/${community.id}`,
      { name, intro, visibility },
      '基本信息已保存',
    )
    if (ok) router.refresh()
  }

  async function mint() {
    clearStatus()
    try {
      const res = await fetch(`/api/communities/${community.id}/invites`, { method: 'POST' })
      if (!res.ok) {
        setError(await errorText(res, '生成邀请码失败'))
        return
      }
      const data = (await res.json()) as { code?: unknown }
      if (typeof data.code !== 'string') {
        setError('生成邀请码失败')
        return
      }
      setMinted(data.code)
      setMessage('邀请码已生成')
      // Local state was seeded from props; a refresh alone would not re-seed it. Read the
      // owner/admin list back so the new code appears immediately in the table.
      const listRes = await fetch(`/api/communities/${community.id}/invites`)
      if (listRes.ok) {
        const list = (await listRes.json()) as { invites?: InviteCode[] }
        if (Array.isArray(list.invites)) setInvites(list.invites)
      }
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    }
  }

  async function revoke(code: string) {
    clearStatus()
    setBusy(`invite:${code}`)
    try {
      const res = await fetch(`/api/communities/${community.id}/invites`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      if (!res.ok) {
        setError(await errorText(res, '撤销失败，请稍后再试'))
        return
      }
      setInvites((current) => current.filter((invite) => invite.code !== code))
      if (minted === code) setMinted('')
      setMessage('邀请码已撤销')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  async function changeJoinMode(next: string) {
    if (next === joinMode) return
    clearStatus()
    setBusy('join-mode')
    try {
      const res = await fetch(`/api/communities/${community.id}/plugins`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ joinPluginId: next }),
      })
      if (!res.ok) {
        setError(await errorText(res, '加入方式修改失败'))
        return
      }
      setJoinMode(next)
      setMessage('加入方式已更新')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  async function changePlugin(
    row: CommunityPluginRow,
    action: 'install' | 'uninstall' | 'enable' | 'disable' | 'upgrade',
  ) {
    clearStatus()
    setBusy(`plugin:${row.id}`)
    const body =
      action === 'install'
        ? { pluginId: row.id, install: true }
        : action === 'uninstall'
          ? { pluginId: row.id, uninstall: true }
          : action === 'upgrade'
            ? { pluginId: row.id, upgrade: true }
            : { pluginId: row.id, enabled: action === 'enable' }
    try {
      const res = await fetch(`/api/communities/${community.id}/plugins`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        setError(await errorText(res, '插件操作失败'))
        return
      }
      setLibrary((current) =>
        current.map((entry) => {
          if (entry.id !== row.id) return entry
          if (action === 'install') {
            return { ...entry, installed: true, enabled: true, installedVersion: entry.version, updatable: false }
          }
          if (action === 'uninstall') {
            return { ...entry, installed: false, enabled: false, installedVersion: '', updatable: false }
          }
          if (action === 'upgrade') {
            return { ...entry, installedVersion: entry.version, updatable: false }
          }
          return { ...entry, enabled: action === 'enable' }
        }),
      )
      setMessage(
        action === 'install'
          ? '插件已安装'
          : action === 'uninstall'
            ? '插件已卸载，数据保留'
            : action === 'upgrade'
              ? '插件已升级'
              : action === 'enable'
                ? '插件已启用'
                : '插件已停用',
      )
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  async function decideRequest(requestId: string, action: 'approve' | 'reject') {
    clearStatus()
    setBusy(`request:${requestId}`)
    try {
      const res = await fetch(`/api/communities/${community.id}/join-requests`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requestId, action }),
      })
      if (!res.ok) {
        setError(await errorText(res, '处理申请失败'))
        return
      }
      setRequests((current) => current.filter((request) => request.id !== requestId))
      setMessage(action === 'approve' ? '已通过申请' : '已拒绝申请')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  async function changeRole(username: string, nextRole: string) {
    const ok = await patch(
      `/api/communities/${community.id}/members/${encodeURIComponent(username)}`,
      { role: nextRole },
      '角色已更新',
    )
    if (ok) router.refresh()
  }

  async function transferTo(username: string) {
    const ok = await patch(
      `/api/communities/${community.id}/members/${encodeURIComponent(username)}`,
      { transfer: true },
      `站长已转让给 ${username}`,
    )
    if (ok) router.refresh()
  }

  async function resolve(reportId: string) {
    const ok = await patch(
      `/api/communities/${community.id}/reports`,
      { reportId },
      '举报已处理',
    )
    if (ok) router.refresh()
  }

  const openReports = reports.filter((report) => report.status === 'open')
  const resolvedReports = reports.filter((report) => report.status !== 'open')
  const pendingRequests = requests.filter((request) => request.status === 'pending')

  return (
    <div className="hc-settings">
      {siteAdmin ? (
        <section className="hc-card">
          <h2 className="hc-section-title">站点邀请码</h2>
          <p className="hc-hint">注册新账号用；站长和站点管理员可以查看和生成。</p>
          <Link className="hc-text-button" href="/me/settings/site#site-invites">
            打开站点管理 →
          </Link>
        </section>
      ) : null}

      <section className="hc-card">
        <h2 className="hc-section-title">基本信息</h2>
        <label className="hc-field">
          社区名称
          <input
            className="hc-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="社区名称"
            maxLength={40}
          />
        </label>
        <label className="hc-field">
          简介
          <textarea
            className="hc-textarea"
            value={intro}
            onChange={(event) => setIntro(event.target.value)}
            placeholder="一两句话介绍这个社区"
            rows={3}
            maxLength={300}
          />
        </label>
        <label className="hc-field">
          可见性
          <select
            className="hc-input"
            value={visibility}
            onChange={(event) =>
              setVisibility(event.target.value as 'private' | 'unlisted' | 'public')
            }
          >
            <option value="private">私密（只有成员可见）</option>
            <option value="unlisted">非公开（知道地址的人可申请）</option>
            <option value="public">公开（公开内容进入探索）</option>
          </select>
        </label>
        <button className="hc-button" type="button" onClick={saveInfo} disabled={busy !== ''}>
          保存
        </button>
        <p className="hc-hint">地址创建后不可修改。</p>
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">主页布局与主题</h2>
        <p className="hc-hint">拖拽模块、实时预览；社区头像和主题色也在这里。</p>
        <Link className="hc-button" href={`/c/${community.slug}/settings/layout`}>
          打开布局与主题 →
        </Link>
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">社区插件库</h2>
        <p className="hc-hint">
          全站审核通过的公共插件。安装后可在「主页布局与主题」里摆放或设为动态背景。
        </p>
        <p style={{ margin: '0 0 10px' }}>
          <Link className="hc-text-button" href="/plugins">
            打开公共插件库（可视化预览与发现）→
          </Link>
        </p>
        {library.length === 0 ? (
          <p className="hc-hint">还没有通过审核的社区插件。</p>
        ) : (
          <ul className="hc-plain-list">
            {library.map((row) => (
              <li key={row.id} className="hc-member-row">
                <span className="hc-member-identity">
                  <span className="hc-member-name">
                    {row.name} <span className="hc-hint">v{row.version}</span>
                  </span>
                  <span className="hc-hint">{row.description}</span>
                  <span className="hc-hint">
                    {row.authorName}
                    {row.originName ? ` · ${row.originName}` : ''}
                  </span>
                </span>
                <span className="hc-member-role">
                  {row.installed ? (row.enabled ? '已启用' : '已停用') : '未安装'}
                  {row.installed && row.updatable ? ` · 可升到 v${row.version}` : ''}
                </span>
                <span className="hc-form-actions hc-plugin-row-actions">
                  {!row.installed ? (
                    <button
                      className="hc-text-button"
                      type="button"
                      disabled={busy === `plugin:${row.id}`}
                      onClick={() => void changePlugin(row, 'install')}
                    >
                      安装
                    </button>
                  ) : (
                    <>
                      <button
                        className="hc-text-button"
                        type="button"
                        disabled={busy === `plugin:${row.id}`}
                        onClick={() => void changePlugin(row, row.enabled ? 'disable' : 'enable')}
                      >
                        {row.enabled ? '停用' : '启用'}
                      </button>
                      {row.updatable ? (
                        <button
                          className="hc-text-button"
                          type="button"
                          disabled={busy === `plugin:${row.id}`}
                          onClick={() => void changePlugin(row, 'upgrade')}
                        >
                          升级
                        </button>
                      ) : null}
                      <ConfirmButton
                        label="卸载"
                        confirmLabel="再点一次确认卸载"
                        busy={busy === `plugin:${row.id}`}
                        onConfirm={() => void changePlugin(row, 'uninstall')}
                      />
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">模板</h2>
        <p className="hc-hint">
          只导出结构，不含成员、内容和聊天记录；创建社区时可导入这份文件。
        </p>
        <a
          className="hc-button hc-template-export"
          href={`/api/communities/${community.id}/template`}
          download
        >
          导出结构文件
        </a>
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">加入方式</h2>
        <label className="hc-field">
          谁可以加入
          <select
            className="hc-input"
            value={joinMode}
            disabled={busy === 'join-mode'}
            onChange={(event) => void changeJoinMode(event.target.value)}
          >
            {joinMode === '' ? (
              <option value="" disabled>
                未设置
              </option>
            ) : null}
            <option value="invite-code">邀请码</option>
            <option value="join-request">申请审批</option>
            <option value="open-join">开放加入</option>
          </select>
        </label>
        <p className="hc-hint">
          邀请码：凭码加入；申请审批：通过后加入；开放加入：点一下就进。私密社区建议用邀请码。
        </p>
      </section>

      {joinMode === 'join-request' ? (
        <section className="hc-card">
          <h2 className="hc-section-title">加入申请</h2>
          {pendingRequests.length === 0 ? <p className="hc-hint">没有待处理的申请。</p> : null}
          {pendingRequests.length > 0 ? (
            <ul className="hc-plain-list">
              {pendingRequests.map((request) => (
                <li key={request.id} className="hc-join-request-row">
                  <span className="hc-member-identity">
                    <span className="hc-member-name">{request.displayName}</span>
                    <span className="hc-member-username">HC号：{request.username}</span>
                  </span>
                  <span className="hc-join-request-message">
                    {request.message || '（没有留言）'}
                  </span>
                  <span className="hc-invite-meta">{shortDate(request.createdAt)}</span>
                  <span className="hc-inline-confirm">
                    <button
                      className="hc-text-button"
                      type="button"
                      disabled={busy === `request:${request.id}`}
                      onClick={() => void decideRequest(request.id, 'approve')}
                    >
                      通过
                    </button>
                    <ConfirmButton
                      label="拒绝"
                      confirmLabel="再点一次确认拒绝"
                      busy={busy === `request:${request.id}`}
                      onConfirm={() => void decideRequest(request.id, 'reject')}
                    />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {joinMode === 'invite-code' ? (
      <section className="hc-card">
        <h2 className="hc-section-title">邀请码</h2>
        <p className="hc-hint">生成邀请码发给成员。</p>
        <button className="hc-button" type="button" onClick={mint}>
          生成邀请码
        </button>
        {minted ? <p className="hc-code">{minted}</p> : null}
        {invites.length === 0 ? (
          <p className="hc-hint">还没有邀请码。</p>
        ) : (
          <ul className="hc-plain-list">
            {invites.map((invite) => (
              <li key={invite.code} className="hc-invite-row">
                <span className="hc-invite-code">{invite.code}</span>
                <span className="hc-invite-meta">
                  {invite.uses}/{invite.maxUses} 次 · {shortDate(invite.expiresAt)} 到期
                </span>
                <ConfirmButton
                  label="撤销"
                  confirmLabel="再点一次确认撤销"
                  busy={busy === `invite:${invite.code}`}
                  onConfirm={() => revoke(invite.code)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      ) : null}

      <section className="hc-card">
        <h2 className="hc-section-title">成员</h2>
        <ul className="hc-plain-list">
          {members.map((member) => {
            return (
              <li key={member.username} className="hc-member-row">
                <span className="hc-member-identity">
                  <span className="hc-member-name">{member.displayName}</span>
                  <span className="hc-member-username">HC号：{member.username}</span>
                </span>
                <span className="hc-member-role">{roleLabel(member.role)}</span>
                {member.role === 'owner' ? null : (
                  <>
                    <select
                      className="hc-input hc-role-select"
                      value={member.role}
                      aria-label={`修改 ${member.username} 的角色`}
                      onChange={(event) => changeRole(member.username, event.target.value)}
                    >
                      <option value="admin">管理员</option>
                      <option value="builder">共建</option>
                      <option value="member">成员</option>
                    </select>
                    {isOwner ? (
                      <ConfirmButton
                        label="转让站长"
                        confirmLabel="再点一次确认转让"
                        onConfirm={() => transferTo(member.username)}
                      />
                    ) : null}
                  </>
                )}
              </li>
            )
          })}
        </ul>
        {isOwner ? (
          <p className="hc-hint">转让后你会变为管理员，且不可撤销。</p>
        ) : null}
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">举报</h2>
        {openReports.length === 0 ? <p className="hc-hint">没有待处理举报。</p> : null}
        {openReports.length > 0 ? (
          <ul className="hc-plain-list">
            {openReports.map((report) => (
              <li key={report.id} className="hc-report-row">
                <span className="hc-report-reason">{report.reason}</span>
                <span className="hc-report-meta">
                  {report.pluginId} · {shortDate(report.createdAt)}
                </span>
                <ConfirmButton
                  label="标记已处理"
                  confirmLabel="再点一次确认"
                  onConfirm={() => resolve(report.id)}
                />
              </li>
            ))}
          </ul>
        ) : null}
        {resolvedReports.length > 0 ? (
          <p className="hc-hint">已处理 {resolvedReports.length} 条。</p>
        ) : null}
      </section>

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
    </div>
  )
}

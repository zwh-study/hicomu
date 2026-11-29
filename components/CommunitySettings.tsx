'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type {
  Space,
  CommunityRole,
  InviteCode,
  JoinRequest,
  Membership,
  PluginManifest,
  PortalPreset,
  Report,
} from '@/lib/types'
import { compressAvatarImage } from '@/lib/image-compress'
import { isCommunityMediaUrl } from '@/lib/media-url'
import { Avatar } from './Avatar'

type Member = Membership & { displayName: string }
type PortalModuleDraft = {
  pluginId: string
  name: string
  mode: 'entry' | 'stream'
  limit: number
}

const STREAMABLE_PLUGINS = new Set(['feed', 'blog', 'qa'])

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
  portalPreset,
  portalModules,
  members,
  plugins,
  availablePlugins,
  reports,
}: {
  community: Space
  role: CommunityRole
  inviteCodes: InviteCode[]
  joinPluginId: string
  joinRequests: (JoinRequest & { displayName: string })[]
  portalPreset: PortalPreset
  portalModules: PortalModuleDraft[]
  members: Member[]
  plugins: { plugin: PluginManifest; enabled: boolean }[]
  availablePlugins: PluginManifest[]
  reports: Report[]
}) {
  const [name, setName] = useState(community.name)
  const [intro, setIntro] = useState(community.intro)
  const [visibility, setVisibility] = useState(community.visibility)
  const [avatarImage, setAvatarImage] = useState<string | null>(community.avatarImage ?? null)
  const [primary, setPrimary] = useState(community.theme.primary)
  const avatarRef = useRef<HTMLInputElement | null>(null)
  const [invites, setInvites] = useState(inviteCodes)
  const [joinMode, setJoinMode] = useState(joinPluginId)
  const [requests, setRequests] = useState(joinRequests)
  const [homePreset, setHomePreset] = useState<PortalPreset>(portalPreset)
  const [homeModules, setHomeModules] = useState<PortalModuleDraft[]>(portalModules)
  const [pluginStates, setPluginStates] = useState(plugins)
  const [library, setLibrary] = useState(availablePlugins)
  const [minted, setMinted] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [pendingPlugin, setPendingPlugin] = useState<string | null>(null)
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

  async function saveTheme() {
    const ok = await patch(`/api/communities/${community.id}`, { primary }, '主题色已保存')
    if (ok) router.refresh()
  }

  async function uploadAvatar(file: File | undefined) {
    if (!file || busy) return
    clearStatus()
    setBusy('avatar')
    try {
      const prepared = await compressAvatarImage(file)
      const form = new FormData()
      form.append('file', prepared)
      const res = await fetch(`/api/communities/${community.id}/media`, {
        method: 'POST',
        body: form,
      })
      if (!res.ok) {
        setError('社区头像上传失败')
        return
      }
      const data = (await res.json().catch(() => ({}))) as { url?: unknown }
      if (!isCommunityMediaUrl(data.url, community.id)) {
        setError('社区头像上传失败')
        return
      }
      const ok = await patch(
        `/api/communities/${community.id}`,
        { avatarImage: data.url },
        '社区头像已保存',
      )
      if (!ok) return
      setAvatarImage(data.url)
      router.refresh()
    } catch {
      setError('图片处理失败，换一张试试')
    } finally {
      setBusy('')
      if (avatarRef.current) avatarRef.current.value = ''
    }
  }

  async function removeAvatar() {
    if (busy) return
    const ok = await patch(
      `/api/communities/${community.id}`,
      { avatarImage: null },
      '已恢复为主题色头像',
    )
    if (!ok) return
    setAvatarImage(null)
    router.refresh()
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

  async function setPlugin(pluginId: string, enabled: boolean) {
    clearStatus()
    setPendingPlugin(null)
    setBusy(`plugin:${pluginId}`)
    try {
      const res = await fetch(`/api/communities/${community.id}/plugins`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId, enabled }),
      })
      if (!res.ok) {
        setError(await errorText(res, '插件修改失败'))
        return
      }
      setPluginStates((current) =>
        current.map((state) => (state.plugin.id === pluginId ? { ...state, enabled } : state)),
      )
      setMessage(enabled ? '插件已启用' : '插件已停用')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  async function installAvailable(plugin: PluginManifest) {
    clearStatus()
    setBusy(`install:${plugin.id}`)
    try {
      const res = await fetch(`/api/communities/${community.id}/plugins`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId: plugin.id, install: true }),
      })
      if (!res.ok) {
        setError(await errorText(res, '安装插件失败'))
        return
      }
      setLibrary((current) => current.filter((item) => item.id !== plugin.id))
      setPluginStates((current) => [...current, { plugin, enabled: true }])
      if (plugin.id !== 'chat' && plugin.surfaces.some((surface) => surface.type === 'home-module')) {
        setHomeModules((current) =>
          current.some((module) => module.pluginId === plugin.id)
            ? current
            : [...current, { pluginId: plugin.id, name: plugin.name, mode: 'entry', limit: 5 }],
        )
      }
      setMessage(`已安装「${plugin.name}」`)
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  async function savePortal() {
    clearStatus()
    setBusy('portal')
    try {
      const res = await fetch(`/api/communities/${community.id}/portal`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          portal: {
            preset: homePreset,
            modules: homeModules.map((module) => ({
              pluginId: module.pluginId,
              mode: module.mode,
              limit: module.limit,
            })),
          },
        }),
      })
      if (!res.ok) {
        setError(await errorText(res, '主页布局保存失败'))
        return
      }
      setMessage('主页布局已保存')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  function setModuleMode(pluginId: string, mode: 'entry' | 'stream') {
    setHomeModules((current) =>
      current.map((module) =>
        module.pluginId === pluginId
          ? { ...module, mode: mode === 'stream' && STREAMABLE_PLUGINS.has(pluginId) ? 'stream' : 'entry' }
          : module,
      ),
    )
  }

  function setModuleLimit(pluginId: string, raw: string) {
    const parsed = Number.parseInt(raw, 10)
    const limit = Number.isFinite(parsed) ? Math.max(1, Math.min(20, parsed)) : 5
    setHomeModules((current) =>
      current.map((module) => (module.pluginId === pluginId ? { ...module, limit } : module)),
    )
  }

  function moveModule(index: number, delta: -1 | 1) {
    setHomeModules((current) => {
      const target = index + delta
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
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
  // Join plugins are managed by the 加入方式 selector above, not by the generic
  // enable/disable list — a disabled active join plugin would silently break joining.
  const manageablePlugins = pluginStates.filter(
    ({ plugin }) => !plugin.surfaces.some((surface) => surface.type === 'join'),
  )

  return (
    <div className="hc-settings">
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
        <h2 className="hc-section-title">社区头像</h2>
        <div className="hc-profile-avatar-row">
          <Avatar
            name={community.name}
            color={community.theme.primary}
            image={avatarImage}
            size={56}
          />
          <div className="hc-profile-avatar-actions">
            <input
              ref={avatarRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              onChange={(event) => void uploadAvatar(event.target.files?.[0])}
            />
            <button
              type="button"
              className="hc-text-button"
              disabled={busy !== ''}
              onClick={() => avatarRef.current?.click()}
            >
              {busy === 'avatar' ? '处理中…' : avatarImage ? '换一张' : '上传社区头像'}
            </button>
            {avatarImage ? (
              <button
                type="button"
                className="hc-text-button"
                disabled={busy !== ''}
                onClick={() => void removeAvatar()}
              >
                移除图片
              </button>
            ) : null}
          </div>
        </div>
        <p className="hc-hint">显示在切换器、消息列表和社区主页。</p>
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">主题</h2>
        <label className="hc-field">
          主题色
          <span className="hc-color-row">
            <input
              className="hc-color-input"
              type="color"
              value={primary}
              onChange={(event) => setPrimary(event.target.value)}
              aria-label="主题色"
            />
            <span className="hc-color-value">{primary}</span>
          </span>
        </label>
        <div
          className="hc-theme-preview"
          style={{ background: `linear-gradient(135deg, ${primary}, ${primary}99)` }}
        >
          预览
        </div>
        <button className="hc-button" type="button" onClick={saveTheme} disabled={busy !== ''}>
          保存主题色
        </button>
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">主页布局</h2>
        <p className="hc-hint">选择社区主页的展示方式。</p>
        <label className="hc-field">
          形式
          <select
            className="hc-input"
            value={homePreset}
            onChange={(event) => setHomePreset(event.target.value as PortalPreset)}
          >
            <option value="entry">入口列表</option>
            <option value="stream">单列信息流</option>
            <option value="grid">双列卡片</option>
            <option value="hc">HC 博客流</option>
          </select>
        </label>

        {homeModules.length === 0 ? (
          <p className="hc-hint">还没有可排列的模块。</p>
        ) : (
          <ul className="hc-plain-list">
            {homeModules.map((module, index) => (
              <li key={module.pluginId} className="hc-portal-settings-row">
                <span className="hc-portal-settings-name">{module.name}</span>
                <select
                  className="hc-input hc-portal-mode"
                  value={module.mode}
                  aria-label={`${module.name} 的呈现方式`}
                  onChange={(event) =>
                    setModuleMode(module.pluginId, event.target.value === 'stream' ? 'stream' : 'entry')
                  }
                >
                  <option value="entry">入口</option>
                  {STREAMABLE_PLUGINS.has(module.pluginId) ? <option value="stream">信息流</option> : null}
                </select>
                {module.mode === 'stream' ? (
                  <label className="hc-portal-limit">
                    显示
                    <input
                      className="hc-input"
                      type="number"
                      min={1}
                      max={20}
                      value={module.limit}
                      aria-label={`${module.name} 显示条数`}
                      onChange={(event) => setModuleLimit(module.pluginId, event.target.value)}
                    />
                    条
                  </label>
                ) : null}
                <span className="hc-inline-confirm">
                  <button
                    className="hc-text-button"
                    type="button"
                    disabled={index === 0}
                    aria-label={`${module.name} 上移`}
                    onClick={() => moveModule(index, -1)}
                  >
                    ↑
                  </button>
                  <button
                    className="hc-text-button"
                    type="button"
                    disabled={index === homeModules.length - 1}
                    aria-label={`${module.name} 下移`}
                    onClick={() => moveModule(index, 1)}
                  >
                    ↓
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <button
          className="hc-button"
          type="button"
          onClick={savePortal}
          disabled={busy === 'portal'}
        >
          {busy === 'portal' ? '保存中…' : '保存主页布局'}
        </button>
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
        <h2 className="hc-section-title">插件</h2>
        <p className="hc-hint">停用后入口会隐藏，数据保留。</p>
        <div className="hc-settings-scroll">
        {manageablePlugins.map(({ plugin, enabled }) => (
          <div key={plugin.id} className="hc-plugin-row">
            <label className="hc-checkbox hc-plugin-label">
              <input
                type="checkbox"
                checked={enabled}
                disabled={plugin.core || busy === `plugin:${plugin.id}`}
                onChange={(event) => {
                  if (event.target.checked) {
                    void setPlugin(plugin.id, true)
                  } else {
                    // Disabling is destructive: arm a confirm instead of applying now.
                    setPendingPlugin(plugin.id)
                  }
                }}
              />
              {plugin.name}
              {plugin.core ? '（核心）' : ''}
            </label>
            {pendingPlugin === plugin.id ? (
              <span className="hc-inline-confirm">
                <span className="hc-hint">停用「{plugin.name}」？</span>
                <ConfirmButton
                  label="停用"
                  confirmLabel="再点一次确认停用"
                  busy={busy === `plugin:${plugin.id}`}
                  onConfirm={() => setPlugin(plugin.id, false)}
                />
                <button className="hc-text-button" type="button" onClick={() => setPendingPlugin(null)}>
                  取消
                </button>
              </span>
            ) : null}
          </div>
        ))}
        </div>
      </section>

      <section className="hc-card">
        <h2 className="hc-section-title">可安装插件</h2>
        <p className="hc-hint">安装后会出现在主页和导航中。</p>
        {library.length === 0 ? (
          <p className="hc-hint">官方插件都装好了。</p>
        ) : (
          <div className="hc-settings-scroll">
            {library.map((plugin) => (
              <div key={plugin.id} className="hc-plugin-row">
                <span className="hc-plugin-label">
                  {plugin.name}
                  <span className="hc-hint"> · {plugin.description}</span>
                </span>
                <button
                  className="hc-text-button"
                  type="button"
                  disabled={busy === `install:${plugin.id}`}
                  onClick={() => void installAvailable(plugin)}
                >
                  {busy === `install:${plugin.id}` ? '安装中…' : '安装'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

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

'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import {
  COMMUNITY_PLUGIN_CODE_MAX,
  COMMUNITY_PLUGIN_ICONS,
  COMMUNITY_PLUGIN_PERMISSIONS,
} from '@/lib/community-plugin-shared'
import CommunityPluginFrame from './CommunityPluginFrame'

export type PluginStudioCommunity = { id: string; name: string; role: string }

export type PluginStudioRow = {
  id: string
  name: string
  description: string
  icon: string
  permissions: string[]
  originSpaceId: string
  approvedVersion: string
  pendingVersion: string
  delisted: boolean
}

const ICONS = COMMUNITY_PLUGIN_ICONS
const PERMISSION_LABELS: Record<string, string> = {
  'members.read': '读取成员目录',
  'content.read': '读取本插件的内容',
  'content.write': '发布、修改、删除内容',
  'media.write': '使用空间媒体（暂未开放）',
}
const PERMISSIONS = COMMUNITY_PLUGIN_PERMISSIONS.map((key) => ({
  key,
  label: PERMISSION_LABELS[key] ?? key,
}))

async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown; error?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
    if (typeof data.error === 'string' && data.error) return data.error
  } catch {
    // Non-JSON body — keep the fallback.
  }
  return fallback
}

/**
 * Author workbench: write one HTML document, declare a small permission set, submit it
 * to site review. Existing plugins only accept new versions; their name/icon/permissions
 * stay fixed so an approval cannot silently change what the community already installed.
 */
export function PluginStudio({
  communities,
  plugins,
}: {
  communities: PluginStudioCommunity[]
  plugins: PluginStudioRow[]
}) {
  const router = useRouter()
  const [editingId, setEditingId] = useState('')
  const [communityId, setCommunityId] = useState(communities[0]?.id ?? '')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState('puzzle')
  const [version, setVersion] = useState('')
  const [permissions, setPermissions] = useState<string[]>([])
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const editing = plugins.find((plugin) => plugin.id === editingId) ?? null

  function reset() {
    setEditingId('')
    setCommunityId(communities[0]?.id ?? '')
    setName('')
    setDescription('')
    setIcon('puzzle')
    setVersion('')
    setPermissions([])
    setCode('')
    setPreview(false)
  }

  function startVersion(plugin: PluginStudioRow) {
    setEditingId(plugin.id)
    setCommunityId(plugin.originSpaceId)
    setName(plugin.name)
    setDescription(plugin.description)
    setIcon(plugin.icon)
    setPermissions(plugin.permissions)
    setVersion('')
    setCode('')
    setPreview(false)
    setError('')
    setMessage('')
  }

  function togglePermission(key: string) {
    setPermissions((current) =>
      current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key],
    )
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    setMessage('')
    if (!version.trim()) {
      setError('请填写版本号，比如 1.0.0')
      return
    }
    if (!code.trim()) {
      setError('请写一点 HTML 或脚本')
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/me/plugins', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(editing ? { pluginId: editing.id } : { communityId }),
          name,
          description,
          icon,
          version: version.trim(),
          permissions,
          code,
        }),
      })
      if (!res.ok) {
        setError(await errorText(res, '提交失败'))
        return
      }
      setMessage('已提交，等站点审核通过后才会出现在社区插件库。')
      setEditingId('')
      setCode('')
      setVersion('')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="hc-settings">
      {error ? (
        <p className="hc-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="hc-form-ok" role="status">
          {message}
        </p>
      ) : null}

      {communities.length === 0 ? (
        <section className="hc-card">
          <p className="hc-hint">要在某个社区做插件，你得先成为那个社区的站长、管理员或共建。</p>
        </section>
      ) : null}

      {plugins.length > 0 ? (
        <section className="hc-card">
          <h2 className="hc-section-title">我的插件</h2>
          <p className="hc-hint">审核通过后进入社区插件库；已安装的社区需手动升级。</p>
          <ul className="hc-plain-list">
            {plugins.map((plugin) => (
              <li key={plugin.id} className="hc-member-row">
                <span className="hc-member-identity">
                  <span className="hc-member-name">{plugin.name}</span>
                  <span className="hc-hint">{plugin.description}</span>
                  <span className="hc-hint">
                    {plugin.pendingVersion
                      ? `v${plugin.pendingVersion} 审核中`
                      : plugin.delisted
                        ? '已被站点下架'
                        : plugin.approvedVersion
                          ? `已上架 v${plugin.approvedVersion}`
                          : '还没有通过的版本'}
                  </span>
                </span>
                <button
                  className="hc-text-button"
                  type="button"
                  onClick={() => startVersion(plugin)}
                >
                  提交新版本
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="hc-card">
        <h2 className="hc-section-title">{editing ? `给「${editing.name}」提交新版本` : '新建插件'}</h2>
        <p className="hc-hint">
          一份插件就是一个 HTML 文档，运行在密封沙箱里：默认禁网、看不到本站 cookie，只能调下面勾选的接口。
        </p>
        <form onSubmit={(event) => void submit(event)}>
          {!editing ? (
            <>
              <label className="hc-field">
                所属社区
                <select
                  className="hc-input"
                  value={communityId}
                  onChange={(event) => setCommunityId(event.target.value)}
                  disabled={communities.length === 0}
                >
                  {communities.map((community) => (
                    <option key={community.id} value={community.id}>
                      {community.name}（{community.role}）
                    </option>
                  ))}
                </select>
              </label>
              <label className="hc-field">
                插件名
                <input
                  className="hc-input"
                  value={name}
                  maxLength={40}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="比如：投票"
                />
              </label>
              <label className="hc-field">
                一句话说明
                <input
                  className="hc-input"
                  value={description}
                  maxLength={120}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="社区里能看到的一句话"
                />
              </label>
              <label className="hc-field">
                图标
                <select className="hc-input" value={icon} onChange={(event) => setIcon(event.target.value)}>
                  {ICONS.map((entry) => (
                    <option key={entry} value={entry}>
                      {entry}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <p className="hc-hint">
              名称、图标和权限沿用第一次提交时的设置；这一版只提交代码。
            </p>
          )}

          <label className="hc-field">
            版本号
            <input
              className="hc-input"
              value={version}
              onChange={(event) => setVersion(event.target.value)}
              placeholder="1.0.0"
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>

          {!editing ? (
            <fieldset className="hc-field">
              <legend>权限</legend>
              {PERMISSIONS.map((permission) => (
                <label key={permission.key} className="hc-hint">
                  <input
                    type="checkbox"
                    checked={permissions.includes(permission.key)}
                    disabled={permission.key === 'media.write'}
                    onChange={() => togglePermission(permission.key)}
                  />{' '}
                  {permission.label}
                </label>
              ))}
            </fieldset>
          ) : null}

          <label className="hc-field">
            HTML
            <textarea
              className="hc-input hc-program-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder={'<!doctype html>\n<html><body>\n  <h1>你好</h1>\n  <script>hic.space.get().then(console.log)</script>\n</body></html>'}
              spellCheck={false}
            />
          </label>
          <p className="hc-hint">
            代码上限 {Math.round(COMMUNITY_PLUGIN_CODE_MAX / 1024)}KB。可以用 window.hic 调接口，
            比如 hic.content.create。
          </p>

          <div className="hc-form-actions">
            <button className="hc-button" type="submit" disabled={busy || communities.length === 0}>
              {busy ? '提交中…' : editing ? '提交新版本' : '提交审核'}
            </button>
            <button
              className="hc-button"
              type="button"
              disabled={!code.trim()}
              onClick={() => setPreview((current) => !current)}
            >
              {preview ? '收起预览' : '沙箱预览'}
            </button>
            {editing ? (
              <button className="hc-button" type="button" onClick={reset}>
                取消
              </button>
            ) : null}
          </div>
        </form>

        {preview && code.trim() ? (
          <CommunityPluginFrame
            className="hc-plugin-preview-frame"
            html={code}
            title="插件预览"
            allowApi={false}
          />
        ) : null}
      </section>
    </section>
  )
}

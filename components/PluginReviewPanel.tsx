'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

export type PluginReviewVersion = { version: string; submittedAt: number }

export type PluginReviewRow = {
  id: string
  name: string
  description: string
  authorName: string
  originName: string
  approvedVersion: string
  pending: PluginReviewVersion[]
  delisted: boolean
}

function shortDate(ts: number): string {
  const date = new Date(ts)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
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
 * Site-level plugin review. A community plugin version is invisible to every community
 * until it is approved here; delisting hides an already-listed plugin without deleting
 * its package or data.
 */
export function PluginReviewPanel({ rows }: { rows: PluginReviewRow[] }) {
  const router = useRouter()
  const [items, setItems] = useState(rows)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [rejecting, setRejecting] = useState('')
  const [note, setNote] = useState('')
  const [confirmDelist, setConfirmDelist] = useState('')

  async function act(
    pluginId: string,
    action: 'approve' | 'reject' | 'delist' | 'restore',
    version?: string,
    reason?: string,
  ) {
    setBusy(`${pluginId}:${version ?? action}`)
    setError('')
    setMessage('')
    try {
      const res = await fetch(`/api/admin/plugins/${encodeURIComponent(pluginId)}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, ...(version ? { version } : {}), ...(reason ? { note: reason } : {}) }),
      })
      if (!res.ok) {
        setError(await errorText(res, '操作失败'))
        return
      }
      setItems((current) =>
        current.map((row) => {
          if (row.id !== pluginId) return row
          if (action === 'approve') {
            return {
              ...row,
              approvedVersion: version ?? row.approvedVersion,
              pending: row.pending.filter((entry) => entry.version !== version),
            }
          }
          if (action === 'reject') {
            return { ...row, pending: row.pending.filter((entry) => entry.version !== version) }
          }
          return { ...row, delisted: action === 'delist' }
        }),
      )
      const wasDelisted = items.find((row) => row.id === pluginId)?.delisted === true
      setMessage(
        action === 'approve'
          ? wasDelisted
            ? '已通过；插件仍是下架状态，要重新上架请点「重新上架」'
            : '已通过，插件进入社区插件库'
          : action === 'reject'
            ? '已拒绝'
            : action === 'delist'
              ? '已下架'
              : '已重新上架',
      )
      setRejecting('')
      setNote('')
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  if (items.length === 0) {
    return (
      <section className="hc-card">
        <h2 className="hc-section-title">插件审核</h2>
        <p className="hc-hint">还没有社区提交插件。</p>
      </section>
    )
  }

  return (
    <section className="hc-card">
      <h2 className="hc-section-title">插件审核</h2>
      <p className="hc-hint">通过后进入全站社区插件库；下架只是隐藏，不删代码和数据。</p>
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
      <ul className="hc-plain-list hc-settings-scroll">
        {items.map((row) => (
          <li key={row.id} className="hc-plugin-review-row">
            <div className="hc-member-identity">
              <span className="hc-member-name">
                {row.name} <span className="hc-hint">{row.id}</span>
              </span>
              <span className="hc-hint">{row.description}</span>
              <span className="hc-hint">
                {row.authorName}
                {row.originName ? ` · ${row.originName}` : ''}
                {row.approvedVersion ? ` · 已上架 v${row.approvedVersion}` : ''}
                {row.delisted ? ' · 已下架' : ''}
              </span>
            </div>

            {row.pending.length === 0 ? (
              <p className="hc-hint">没有待审版本。</p>
            ) : (
              <ul className="hc-plain-list">
                {row.pending.map((version) => {
                  const key = `${row.id}:${version.version}`
                  return (
                    <li key={version.version} className="hc-plugin-review-version">
                      <span>
                        待审 v{version.version} · {shortDate(version.submittedAt)}
                      </span>
                      <span className="hc-form-actions">
                        <Link
                          className="hc-text-button"
                          href={`/me/settings/site/plugins/${row.id}/${version.version}`}
                        >
                          预览
                        </Link>
                        <button
                          className="hc-text-button"
                          type="button"
                          disabled={busy === key}
                          onClick={() => void act(row.id, 'approve', version.version)}
                        >
                          通过
                        </button>
                        {rejecting === key ? (
                          <>
                            <input
                              className="hc-input hc-plugin-note"
                              value={note}
                              maxLength={500}
                              placeholder="拒绝理由（可选）"
                              onChange={(event) => setNote(event.target.value)}
                            />
                            <button
                              className="hc-text-button"
                              type="button"
                              disabled={busy === key}
                              onClick={() => void act(row.id, 'reject', version.version, note)}
                            >
                              确认拒绝
                            </button>
                            <button
                              className="hc-text-button"
                              type="button"
                              onClick={() => {
                                setRejecting('')
                                setNote('')
                              }}
                            >
                              取消
                            </button>
                          </>
                        ) : (
                          <button
                            className="hc-text-button"
                            type="button"
                            onClick={() => {
                              setRejecting(key)
                              setNote('')
                            }}
                          >
                            拒绝
                          </button>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}

            <div className="hc-form-actions">
              {row.delisted ? (
                <button
                  className="hc-text-button"
                  type="button"
                  disabled={busy === `${row.id}:restore`}
                  onClick={() => void act(row.id, 'restore')}
                >
                  重新上架
                </button>
              ) : (
                <button
                  className="hc-text-button"
                  type="button"
                  disabled={busy === `${row.id}:delist`}
                  onClick={() => {
                    if (confirmDelist === row.id) {
                      setConfirmDelist('')
                      void act(row.id, 'delist')
                    } else {
                      setConfirmDelist(row.id)
                    }
                  }}
                >
                  {confirmDelist === row.id ? '再点一次确认下架' : '下架'}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

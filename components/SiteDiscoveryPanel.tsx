'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { DiscoveryAdminRow } from '@/lib/community-discovery'

export function SiteDiscoveryPanel({ initial }: { initial: DiscoveryAdminRow[] }) {
  const router = useRouter()
  const [rows, setRows] = useState(initial)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function act(spaceId: string, action: 'feature' | 'unfeature' | 'block' | 'unblock') {
    if (busy) return
    setBusy(`${spaceId}:${action}`)
    setError('')
    try {
      const res = await fetch('/api/admin/discovery', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ spaceId, action }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: string } | null
        setError(data?.message || '操作失败')
        return
      }
      const data = (await res.json()) as {
        featuredAt: number | null
        discoveryBlockedAt: number | null
      }
      setRows((current) =>
        current.map((row) =>
          row.id === spaceId
            ? { ...row, featuredAt: data.featuredAt, discoveryBlockedAt: data.discoveryBlockedAt }
            : row,
        ),
      )
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="hc-card" id="site-discovery">
      <h2 className="hc-section-title">社区曝光管理</h2>
      <p className="hc-hint">
        开启「允许推荐展示」的公开社区会出现在新用户社区广场与探索页；站点管理员可置顶推荐或屏蔽曝光。
      </p>
      {error ? (
        <p className="hc-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="hc-hint">暂无公开社区。</p>
      ) : (
        <ul className="hc-plain-list hc-settings-scroll">
          {rows.map((row) => {
            const blocked = Boolean(row.discoveryBlockedAt)
            const featured = Boolean(row.featuredAt) && !blocked
            const status = blocked
              ? '已屏蔽曝光'
              : !row.discoverable
                ? '未开启曝光'
                : featured
                  ? '精选推荐'
                  : '曝光中'
            return (
              <li key={row.id} className="hc-member-row">
                <span className="hc-member-identity">
                  <Link className="hc-member-name hc-link" href={`/c/${row.slug}`}>
                    {row.name}
                  </Link>
                  <span className="hc-hint">
                    /c/{row.slug} · {row.memberCount} 人
                  </span>
                </span>
                <span
                  className={
                    featured || (!blocked && row.discoverable)
                      ? 'hc-vis-chip hc-vis-public'
                      : 'hc-vis-chip hc-hidden-chip'
                  }
                >
                  {status}
                </span>
                <span className="hc-form-actions">
                  {!blocked ? (
                    row.discoverable ? (
                      <button
                        type="button"
                        className="hc-text-button"
                        disabled={busy !== ''}
                        onClick={() => void act(row.id, featured ? 'unfeature' : 'feature')}
                      >
                        {featured ? '取消推荐' : '置顶推荐'}
                      </button>
                    ) : null
                  ) : null}
                  <button
                    type="button"
                    className="hc-text-button"
                    disabled={busy !== ''}
                    onClick={() => void act(row.id, blocked ? 'unblock' : 'block')}
                  >
                    {blocked ? '恢复曝光' : '屏蔽曝光'}
                  </button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

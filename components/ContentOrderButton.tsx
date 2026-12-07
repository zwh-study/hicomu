'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export interface OrderableItem {
  id: string
  title: string
  meta?: string
}

export function ContentOrderButton({
  apiUrl,
  pluginId,
  items,
  pinnedIds = [],
  label = '置顶',
  onSaved,
}: {
  apiUrl: string
  pluginId: 'blog' | 'qa' | 'programs'
  items: OrderableItem[]
  pinnedIds?: string[]
  label?: string
  onSaved?: () => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState<string[]>(pinnedIds)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const byId = new Map(items.map((item) => [item.id, item]))
  const pinnedItems = pinned
    .map((id) => byId.get(id))
    .filter((item): item is OrderableItem => Boolean(item))
  const pinnedSet = new Set(pinned)
  const unpinnedItems = items.filter((item) => !pinnedSet.has(item.id))

  function openSheet() {
    setPinned(pinnedIds.filter((id) => byId.has(id)))
    setError('')
    setOpen(true)
  }

  function pin(id: string) {
    setPinned((current) => (current.includes(id) ? current : [...current, id]))
  }

  function unpin(id: string) {
    setPinned((current) => current.filter((item) => item !== id))
  }

  function movePinned(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= pinnedItems.length) return
    setPinned((current) => {
      const next = [...current]
      const [id] = next.splice(index, 1)
      next.splice(target, 0, id)
      return next
    })
  }

  async function save(ids: string[]) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const res = await fetch(apiUrl, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId, ids }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: string } | null
        setError(data?.message || '保存置顶失败')
        return
      }
      setOpen(false)
      onSaved?.()
      router.refresh()
    } catch {
      setError('网络异常，保存置顶失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="hc-text-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openSheet}
      >
        {pinnedIds.length > 0 ? `${label} · ${pinnedIds.length}` : label}
      </button>
      {open ? (
        <div className="hc-sheet-backdrop" onClick={() => setOpen(false)}>
          <div
            className="hc-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="管理置顶内容"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="hc-sheet-head">
              <strong>置顶管理</strong>
              <button type="button" className="hc-text-button" onClick={() => setOpen(false)}>
                关闭
              </button>
            </div>
            <p className="hc-hint" style={{ margin: '4px 0 10px' }}>
              可将部分内容置顶并调整它们的先后顺序，其余内容保持默认时间排序。
            </p>
            <div className="hc-list" style={{ maxHeight: '50vh', overflowY: 'auto', gap: 6 }}>
              <div className="hc-hint" style={{ fontSize: 12, fontWeight: 600 }}>
                已置顶（{pinnedItems.length}）
              </div>
              {pinnedItems.length === 0 ? (
                <p className="hc-hint" style={{ margin: '2px 0 6px', fontSize: 12 }}>
                  暂无置顶项，从下方选择要置顶的内容。
                </p>
              ) : (
                pinnedItems.map((item, index) => (
                  <div
                    key={item.id}
                    className="hc-card"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '8px 10px',
                      margin: 0,
                      borderColor: 'var(--hc-primary)',
                    }}
                  >
                    <span className="hc-hint" style={{ minWidth: 20, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {index + 1}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.title || '（无标题）'}
                      </div>
                      {item.meta ? (
                        <div className="hc-hint" style={{ fontSize: 12 }}>
                          {item.meta}
                        </div>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="hc-text-button"
                      disabled={index === 0 || saving}
                      onClick={() => movePinned(index, -1)}
                      aria-label="上移"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="hc-text-button"
                      disabled={index === pinnedItems.length - 1 || saving}
                      onClick={() => movePinned(index, 1)}
                      aria-label="下移"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="hc-text-button"
                      disabled={saving}
                      onClick={() => unpin(item.id)}
                    >
                      取消置顶
                    </button>
                  </div>
                ))
              )}

              <div className="hc-hint" style={{ fontSize: 12, fontWeight: 600, marginTop: 8 }}>
                未置顶（{unpinnedItems.length}）
              </div>
              {unpinnedItems.map((item) => (
                <div
                  key={item.id}
                  className="hc-card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    margin: 0,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.title || '（无标题）'}
                    </div>
                    {item.meta ? (
                      <div className="hc-hint" style={{ fontSize: 12 }}>
                        {item.meta}
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="hc-text-button"
                    disabled={saving}
                    onClick={() => pin(item.id)}
                  >
                    置顶
                  </button>
                </div>
              ))}
            </div>
            {error ? (
              <p className="hc-error" role="alert" style={{ marginTop: 8 }}>
                {error}
              </p>
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 12 }}>
              <button
                type="button"
                className="hc-text-button"
                disabled={saving || pinned.length === 0}
                onClick={() => void save([])}
              >
                清空置顶
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="hc-text-button" disabled={saving} onClick={() => setOpen(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className="hc-button"
                  disabled={saving}
                  onClick={() => void save(pinnedItems.map((item) => item.id))}
                >
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

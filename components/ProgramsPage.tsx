'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Avatar } from './Avatar'
import { BackLink } from './BackLink'
import { ContentOrderButton } from './ContentOrderButton'
import { programIconText, programTileColor } from '@/lib/program-display'

interface VersionMeta {
  title: string
  ts: number
  bytes: number
  category?: string
}

interface ProgramListItem {
  id: string
  owner: string
  ownerName: string
  ownerColor: string
  ownerImage: string | null
  live?: VersionMeta
  pending?: VersionMeta
  lastReview?: { status: 'approved' | 'rejected'; reason?: string; title?: string; ts: number; by: string }
  updatedAt: number
  hiddenAt?: number
  hiddenBy?: string
  exploreAt?: number
  exploreBy?: string
}

interface MineItem extends ProgramListItem {}

interface ListResponse {
  programs: ProgramListItem[]
  pinnedIds?: string[]
  mine: MineItem[]
  pending: ProgramListItem[]
  hidden: ProgramListItem[]
  moderator: boolean
  quota: { bytes: number; used: number; count: number; maxCount: number }
  titleMax: number
  categories: Array<{ key: string; label: string }>
  defaultCategory: string
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function categoryLabel(list: ListResponse, key: string | undefined): string {
  return list.categories.find((category) => category.key === key)?.label ?? '其他'
}

async function readError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown; error?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
    if (typeof data.error === 'string' && data.error) return data.error
  } catch {
    // not JSON
  }
  return '操作失败，请稍后再试'
}

function ProgramTile({ program, slug }: { program: ProgramListItem; slug: string }) {
  const version = program.live!
  return (
    <Link className="hc-program-tile" href={`/c/${slug}/programs/${program.id}`}>
      <span className="hc-program-icon" style={{ background: programTileColor(version.title) }} aria-hidden="true">
        {programIconText(version.title)}
      </span>
      <span className="hc-program-tile-name">{version.title}</span>
      <span className="hc-program-tile-meta">
        {program.ownerName} · {formatBytes(version.bytes)}
      </span>
    </Link>
  )
}

export function ProgramsPage({
  spaceId,
  slug,
  communityName,
  communityPublic,
  moderator: initialModerator,
}: {
  spaceId: string
  slug: string
  communityName: string
  /** Only a public community can publish programs to explore. */
  communityPublic: boolean
  moderator: boolean
}) {
  const [list, setList] = useState<ListResponse | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [category, setCategory] = useState('')
  const [rejecting, setRejecting] = useState('')
  const [reason, setReason] = useState('')

  async function load() {
    setError('')
    try {
      const res = await fetch(`/api/communities/${spaceId}/programs`)
      if (!res.ok) {
        setError(await readError(res))
        return
      }
      setList((await res.json()) as ListResponse)
    } catch {
      setError('网络异常，请稍后再试')
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaceId])

  async function review(
    programId: string,
    action: 'approve' | 'reject' | 'hide' | 'restore' | 'explore' | 'unexplore',
  ) {
    setBusy(`${action}:${programId}`)
    setError('')
    try {
      const res = await fetch(`/api/communities/${spaceId}/programs/${programId}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'reject' && rejecting === programId ? { reason } : {}),
        }),
      })
      if (!res.ok) {
        setError(await readError(res))
        return
      }
      if (action === 'reject') {
        setRejecting('')
        setReason('')
      }
      await load()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy('')
    }
  }

  if (!list) {
    return (
      <div className="hc-programs-page">
        <div className="hc-page-head">
          <BackLink fallback={`/c/${slug}`} label={communityName} />
        </div>
        {error ? <p className="hc-form-error">{error}</p> : <p className="hc-empty-line">正在打开小程序货架…</p>}
      </div>
    )
  }

  const visible = category
    ? list.programs.filter((program) => (program.live?.category ?? list.defaultCategory) === category)
    : list.programs
  const moderator = list.moderator || initialModerator

  return (
    <div className="hc-programs-page">
      <div className="hc-page-head">
        <BackLink fallback={`/c/${slug}`} label={communityName} />
        <div className="hc-programs-head-actions">
          {moderator && list.programs.length > 1 ? (
            <ContentOrderButton
              apiUrl={`/api/communities/${spaceId}/content-order`}
              pluginId="programs"
              items={list.programs.map((program) => ({
                id: program.id,
                title: program.live?.title ?? '小程序',
                meta: program.ownerName,
              }))}
              pinnedIds={list.pinnedIds ?? []}
              onSaved={() => void load()}
            />
          ) : null}
          <Link className="hc-button" href={`/c/${slug}/programs/new`}>
            上传小程序
          </Link>
        </div>
      </div>

      <header className="hc-programs-hero">
        <h1>小程序</h1>
        <p>社区成员写的单页小玩意，点开就在沙箱里跑。</p>
      </header>

      {error ? <p className="hc-form-error">{error}</p> : null}

      <div className="hc-chip-row hc-programs-cats">
        <button
          type="button"
          className={category === '' ? 'hc-chip hc-chip-on' : 'hc-chip'}
          onClick={() => setCategory('')}
        >
          全部
        </button>
        {list.categories.map((item) => (
          <button
            key={item.key}
            type="button"
            className={category === item.key ? 'hc-chip hc-chip-on' : 'hc-chip'}
            onClick={() => setCategory(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="hc-empty-line">这个分类下还没有小程序。上传第一个吧。</p>
      ) : (
        <div className="hc-program-grid">
          {visible.map((program) => (
            <ProgramTile key={program.id} program={program} slug={slug} />
          ))}
        </div>
      )}

      {list.mine.length > 0 ? (
        <section className="hc-programs-section">
          <h2>我的小程序</h2>
          <p className="hc-programs-quota">
            {list.quota.count}/{list.quota.maxCount} 个 · 已用 {formatBytes(list.quota.used)} /{' '}
            {formatBytes(list.quota.bytes)}
          </p>
          <div className="hc-program-rows">
            {list.mine.map((program) => {
              const version = program.pending ?? program.live
              const status = program.hiddenAt
                ? '已下架'
                : program.pending
                  ? '待审核'
                  : program.live
                    ? '已上线'
                    : '未上线'
              return (
                <div key={program.id} className="hc-program-row">
                  <span className="hc-program-row-main">
                    <span className="hc-program-row-title">{version?.title ?? '（无内容）'}</span>
                    <span className="hc-program-row-meta">
                      {status}
                      {version ? ` · ${categoryLabel(list, version.category)} · ${formatBytes(version.bytes)}` : ''}
                      {program.exploreAt ? ' · 已开放到探索' : ''}
                    </span>
                    {program.lastReview?.status === 'rejected' && program.lastReview.reason ? (
                      <span className="hc-program-row-reject">驳回理由：{program.lastReview.reason}</span>
                    ) : null}
                  </span>
                  {program.live && !program.hiddenAt ? (
                    <Link className="hc-text-button" href={`/c/${slug}/programs/${program.id}`}>
                      打开
                    </Link>
                  ) : null}
                  {program.pending ? (
                    <Link className="hc-text-button" href={`/c/${slug}/programs/${program.id}?v=pending`}>
                      预览待审
                    </Link>
                  ) : null}
                  {/* The author controls their own program's explore placement, once it
                      is live and the community is public. */}
                  {program.live && !program.hiddenAt && communityPublic ? (
                    <button
                      type="button"
                      className="hc-text-button"
                      disabled={busy !== ''}
                      onClick={() => void review(program.id, program.exploreAt ? 'unexplore' : 'explore')}
                    >
                      {program.exploreAt ? '从探索撤回' : '开放到探索'}
                    </button>
                  ) : null}
                  <Link className="hc-text-button" href={`/c/${slug}/programs/${program.id}/edit`}>
                    编辑
                  </Link>
                </div>
              )
            })}
          </div>
        </section>
      ) : null}

      {moderator && list.pending.length > 0 ? (
        <section className="hc-programs-section">
          <h2>待审核（{list.pending.length}）</h2>
          <div className="hc-program-rows">
            {list.pending.map((program) => (
              <div key={program.id} className="hc-program-row">
                <span className="hc-program-row-main">
                  <span className="hc-program-row-title">{program.pending?.title}</span>
                  <span className="hc-program-row-meta">
                    <Avatar
                      name={program.ownerName}
                      color={program.ownerColor}
                      image={program.ownerImage}
                      size={16}
                      href={`/h/${program.owner}`}
                    />
                    {program.ownerName} · {formatBytes(program.pending?.bytes ?? 0)}
                  </span>
                  {rejecting === program.id ? (
                    <input
                      className="hc-input hc-program-reason"
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      maxLength={200}
                      placeholder="驳回理由（作者会看到）"
                    />
                  ) : null}
                </span>
                <Link className="hc-text-button" href={`/c/${slug}/programs/${program.id}?v=pending`}>
                  预览
                </Link>
                <button
                  type="button"
                  className="hc-text-button"
                  disabled={busy !== ''}
                  onClick={() => void review(program.id, 'approve')}
                >
                  {busy === `approve:${program.id}` ? '处理中…' : '通过'}
                </button>
                <button
                  type="button"
                  className="hc-text-button hc-text-button-confirm"
                  disabled={busy !== ''}
                  onClick={() => {
                    if (rejecting === program.id) void review(program.id, 'reject')
                    else setRejecting(program.id)
                  }}
                >
                  {rejecting === program.id ? '确认驳回' : '驳回'}
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {moderator && list.hidden.length > 0 ? (
        <section className="hc-programs-section">
          <h2>已下架</h2>
          <div className="hc-program-rows">
            {list.hidden.map((program) => (
              <div key={program.id} className="hc-program-row">
                <span className="hc-program-row-main">
                  <span className="hc-program-row-title">{program.live?.title ?? program.pending?.title}</span>
                  <span className="hc-program-row-meta">作者 {program.ownerName}</span>
                </span>
                <button
                  type="button"
                  className="hc-text-button"
                  disabled={busy !== ''}
                  onClick={() => void review(program.id, 'restore')}
                >
                  恢复
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {moderator && list.programs.length > 0 ? (
        <section className="hc-programs-section">
          <h2>管理</h2>
          <p className="hc-hint">
            开放到探索后，别的社区和游客也能在探索页打开运行；只对公开社区的小程序生效。
          </p>
          <div className="hc-program-rows">
            {list.programs.map((program) => {
              const onExplore = Boolean(program.exploreAt)
              return (
                <div key={program.id} className="hc-program-row">
                  <span className="hc-program-row-main">
                    <span className="hc-program-row-title">{program.live?.title}</span>
                    <span className="hc-program-row-meta">
                      作者 {program.ownerName}
                      {onExplore ? ' · 已开放到探索' : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={onExplore ? 'hc-text-button' : 'hc-text-button'}
                    disabled={busy !== ''}
                    onClick={() => void review(program.id, onExplore ? 'unexplore' : 'explore')}
                  >
                    {busy === `explore:${program.id}`
                      ? '处理中…'
                      : busy === `unexplore:${program.id}`
                        ? '处理中…'
                        : onExplore
                          ? '从探索撤回'
                          : '开放到探索'}
                  </button>
                  <button
                    type="button"
                    className="hc-text-button hc-text-button-confirm"
                    disabled={busy !== ''}
                    onClick={() => void review(program.id, 'hide')}
                  >
                    下架
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      ) : null}
    </div>
  )
}

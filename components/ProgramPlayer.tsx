'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { BackLink } from './BackLink'
import ProgramSandbox from './ProgramSandbox'
import { PROGRAM_DATA_NAMESPACE_MAX } from '@/lib/program-limits'

/**
 * Full play surface for one program. HTML is fetched as JSON and injected as `srcdoc`:
 * giving the iframe a URL of ours would turn user code into a first-party document.
 */
export function ProgramPlayer({
  spaceId,
  slug,
  communityName,
  programId,
  title,
  slot,
  mine,
  backFallback,
  backLabel,
  communityHref,
}: {
  spaceId: string
  slug: string
  communityName: string
  programId: string
  title: string
  slot: 'live' | 'pending'
  mine: boolean
  backFallback?: string
  backLabel?: string
  communityHref?: string
}) {
  const [html, setHtml] = useState<string | null>(null)
  const [canExternal, setCanExternal] = useState(false)
  const [error, setError] = useState('')
  const [usage, setUsage] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const res = await fetch(
          `/api/communities/${spaceId}/programs/${programId}/html?v=${slot}`,
        )
        const data = (await res.json().catch(() => null)) as
          | { html?: unknown; canExternal?: unknown; message?: unknown }
          | null
        if (!alive) return
        if (!res.ok || !data || typeof data.html !== 'string') {
          setError(typeof data?.message === 'string' ? data.message : '这个小程序打不开')
          return
        }
        setCanExternal(data.canExternal === true)
        setHtml(data.html)
      } catch {
        if (alive) setError('网络异常，没能取到小程序')
      }
    })()
    return () => {
      alive = false
    }
  }, [spaceId, programId, slot])

  return (
    <div className="hc-program-run">
      <div className="hc-program-run-head hc-page-head">
        <BackLink fallback={backFallback ?? `/c/${slug}/programs`} label={backLabel ?? '小程序'} />
        <span className="hc-program-run-title">{title}</span>
        {slot === 'pending' ? <span className="hc-program-run-badge">待审预览</span> : null}
        {mine ? (
          <Link className="hc-text-button" href={`/c/${slug}/programs/${programId}/edit`}>
            编辑
          </Link>
        ) : null}
        {communityHref ? (
          <Link className="hc-program-run-community hc-link" href={communityHref}>
            {communityName}
          </Link>
        ) : (
          <span className="hc-program-run-community">{communityName}</span>
        )}
      </div>

      {error ? <p className="hc-form-error">{error}</p> : null}

      {html === null && !error ? <p className="hc-empty-line">正在打开…</p> : null}

      {html !== null ? (
        <ProgramSandbox
          className="hc-program-sandbox"
          html={html}
          title={title}
          spaceId={spaceId}
          programId={slot === 'live' ? programId : undefined}
          canExternal={canExternal}
          onUsage={(next: { mine: number }) => setUsage(next.mine)}
        />
      ) : null}

      {usage !== null ? (
        <p className="hc-program-usage">
          这份小程序里我的数据：{(usage / 1024).toFixed(usage < 10 * 1024 ? 1 : 0)} KB /{' '}
          {(PROGRAM_DATA_NAMESPACE_MAX / 1024 / 1024).toFixed(0)} MB
        </p>
      ) : null}
    </div>
  )
}

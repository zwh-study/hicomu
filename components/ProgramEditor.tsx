'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { PROGRAM_CATEGORIES, PROGRAM_DEFAULT_CATEGORY } from '@/lib/program-categories'

/**
 * Submit a new program or a new version of one.
 *
 * The code box is uncontrolled on purpose: a 1 MB document must not be compared and
 * re-rendered on every keystroke. It is read once, when submitting.
 */
export function ProgramEditor({
  spaceId,
  slug,
  communityName,
  programId,
  initialTitle,
  initialCategory,
  initialHtml,
  hasLive,
  hasPending,
}: {
  spaceId: string
  slug: string
  communityName: string
  programId?: string
  initialTitle: string
  initialCategory: string
  initialHtml: string
  hasLive: boolean
  hasPending: boolean
}) {
  const router = useRouter()
  const codeRef = useRef<HTMLTextAreaElement>(null)
  const [title, setTitle] = useState(initialTitle)
  const [category, setCategory] = useState(initialCategory || PROGRAM_DEFAULT_CATEGORY)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit() {
    setError('')
    setMessage('')
    const html = codeRef.current?.value ?? ''
    if (!title.trim()) {
      setError('请先给小程序起个名字')
      return
    }
    if (!html.trim()) {
      setError('HTML 内容为空')
      return
    }
    setBusy(true)
    try {
      const res = await fetch(`/api/communities/${spaceId}/programs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: programId, title, category, html }),
      })
      const data = (await res.json().catch(() => null)) as
        | { message?: unknown; unchanged?: unknown; categoryOnly?: unknown }
        | null
      if (!res.ok) {
        setError(typeof data?.message === 'string' ? data.message : '提交失败，请稍后再试')
        return
      }
      if (data?.unchanged === true) {
        setMessage('跟线上那版一模一样，没有产生新的待审版本。')
        return
      }
      router.push(`/c/${slug}/programs`)
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="hc-program-editor">
      <div className="hc-page-head">
        <Link className="hc-back" href={`/c/${slug}/programs`}>
          ← 小程序
        </Link>
        <span className="hc-program-run-community">{communityName}</span>
      </div>

      <header className="hc-programs-hero">
        <h1>{programId ? '编辑小程序' : '上传小程序'}</h1>
        <p>
          一个单文件 HTML。提交后进入待审，社区站长/管理员通过后才会上线
          {hasLive ? '；现在线上的版本会继续可用，审核通过才替换。' : '。'}
        </p>
        {hasPending ? <p className="hc-program-editor-note">这份现在压着一个待审的新版本，保存会覆盖它。</p> : null}
      </header>

      {error ? <p className="hc-form-error">{error}</p> : null}
      {message ? <p className="hc-form-ok">{message}</p> : null}

      <label className="hc-field">
        <span>名字</span>
        <input
          className="hc-input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={30}
          placeholder="例如：2048"
        />
      </label>

      <label className="hc-field">
        <span>分类</span>
        <select className="hc-input" value={category} onChange={(event) => setCategory(event.target.value)}>
          {PROGRAM_CATEGORIES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </label>

      <label className="hc-field">
        <span>HTML</span>
        <textarea
          ref={codeRef}
          className="hc-input hc-program-code"
          defaultValue={initialHtml}
          spellCheck={false}
          placeholder="<!doctype html> …"
        />
      </label>

      <div className="hc-form-actions">
        <button type="button" className="hc-button" disabled={busy} onClick={() => void submit()}>
          {busy ? '提交中…' : '提交审核'}
        </button>
      </div>

      <p className="hc-program-editor-hint">
        小程序在密封沙箱里跑：拿不到登录态、读不到站内数据，也不能跳到站外。
        它可以用 <code>hez.storage</code> 存自己这一份的个人数据。
      </p>
    </div>
  )
}

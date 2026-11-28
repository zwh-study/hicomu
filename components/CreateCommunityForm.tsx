'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import {
  MAX_TEMPLATE_BYTES,
  officialTemplates,
  parseTemplate,
  type Template,
} from '@/lib/templates'

const SLUG_RE = /^[a-z0-9-]{3,32}$/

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
 * Create a community. The API answers `{error, message}` for both `slug_taken` and
 * `invalid_slug`, so failures land as the server's own sentence rather than a guess.
 * On success it remembers the new community as "current" (best effort) and navigates in.
 */
export function CreateCommunityForm() {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [intro, setIntro] = useState('')
  const [visibility, setVisibility] = useState<'private' | 'unlisted' | 'public'>('private')
  const [templateId, setTemplateId] = useState(officialTemplates[0].id)
  const [imported, setImported] = useState<Template | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  const filled = name.trim() !== '' && slug.trim() !== ''

  async function loadTemplate(file: File | undefined) {
    setError('')
    if (!file) return
    if (file.size > MAX_TEMPLATE_BYTES) {
      setError('模板文件过大（上限 64KB）')
      return
    }
    try {
      const parsed = parseTemplate(JSON.parse(await file.text()) as unknown)
      setImported(parsed)
    } catch {
      setImported(null)
      setError('模板格式不正确')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !filled) return
    if (!SLUG_RE.test(slug.trim())) {
      setError('社区地址需为 3-32 位小写字母、数字或连字符')
      return
    }
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/communities', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim(),
          intro: intro.trim(),
          visibility,
          templateId,
          ...(imported ? { template: imported } : {}),
        }),
      })
      if (!res.ok) {
        setError(await errorText(res, '创建失败，请稍后再试'))
        return
      }
      const data = (await res.json()) as { community?: { id?: unknown; slug?: unknown } }
      const created = data.community
      if (!created || typeof created.id !== 'string' || typeof created.slug !== 'string') {
        setError('创建失败：响应异常')
        return
      }
      // Remember it as the current community; a failure here must not block entry.
      try {
        await fetch('/api/prefs/current-community', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ spaceId: created.id }),
        })
      } catch {
        // The cookie is a convenience only.
      }
      router.push(`/c/${created.slug}`)
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="hc-card">
      <h2 className="hc-section-title">创建社区</h2>
      <form className="hc-form" onSubmit={submit}>
        <label className="hc-field">
          社区名称
          <input
            className="hc-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：深蓝小站"
            maxLength={40}
          />
        </label>
        <label className="hc-field">
          社区地址
          <span className="hc-slug-row">
            <span className="hc-slug-prefix">/c/</span>
            <input
              className="hc-input"
              value={slug}
              onChange={(event) => setSlug(event.target.value.toLowerCase())}
              placeholder="my-community"
              maxLength={32}
              autoCapitalize="none"
              spellCheck={false}
            />
          </span>
        </label>
        <label className="hc-field">
          一句介绍
          <textarea
            className="hc-textarea"
            value={intro}
            onChange={(event) => setIntro(event.target.value)}
            placeholder="这个社区是做什么的？（可留空）"
            rows={3}
            maxLength={300}
          />
        </label>
        <label className="hc-field">
          模板
          <select
            className="hc-input"
            value={templateId}
            disabled={Boolean(imported)}
            onChange={(event) => setTemplateId(event.target.value)}
          >
            {officialTemplates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}（{template.description}）
              </option>
            ))}
          </select>
        </label>
        <label className="hc-field">
          导入模板（可选）
          <input
            className="hc-input"
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              void loadTemplate(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </label>
        {imported ? (
          <p className="hc-hint hc-hint-strong">
            已导入「{imported.name}」：{imported.plugins.map((plugin) => plugin.id).join('、')}。{' '}
            <button className="hc-text-button" type="button" onClick={() => setImported(null)}>
              取消导入
            </button>
          </p>
        ) : null}
        <label className="hc-field">
          可见性
          <select
            className="hc-input"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as 'private' | 'unlisted' | 'public')}
          >
            <option value="private">私密（只有成员可见）</option>
            <option value="unlisted">非公开（知道地址的人可申请）</option>
            <option value="public">公开（内容可进入探索）</option>
          </select>
        </label>
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="hc-button" type="submit" disabled={busy || !filled}>
          {busy ? '创建中…' : '创建'}
        </button>
        <p className="hc-hint">地址创建后不可修改。公开社区里，每条内容还可以单独选择是否公开。</p>
      </form>
    </section>
  )
}

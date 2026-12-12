'use client'

import { useState } from 'react'
import { defaultConfigFromSchema, parseConfigSchema } from '@/lib/community-plugin-shared'
import type { ConfigFieldSchema } from '@/lib/types'

/**
 * Zero-code "普通模式" form renderer driven by a plugin's `configSchema`.
 * Shared between PortalLayoutStudio (block/layer settings) and the Plugin Studio.
 */
export function SchemaForm({
  schema: rawSchema,
  value,
  onChange,
  mediaUploadUrl,
  emptyHint = '这个插件没有可调参数，或者你可以切换到 AI / 专家模式继续定制。',
}: {
  schema: Record<string, unknown> | undefined
  value: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
  /** Optional `/api/communities/<id>/media` or `/api/homes/<id>/media` for image/audio fields. */
  mediaUploadUrl?: string
  emptyHint?: string
}) {
  const schema = parseConfigSchema(rawSchema)
  const defaults = defaultConfigFromSchema(schema)
  const entries = Object.entries(schema.properties)
  const [uploadingKey, setUploadingKey] = useState<string | null>(null)
  const [uploadErr, setUploadErr] = useState('')

  if (entries.length === 0) {
    return <p className="hc-hint">{emptyHint}</p>
  }

  function setField(key: string, nextVal: unknown) {
    onChange({ ...defaults, ...value, [key]: nextVal })
  }

  async function handleFileUpload(key: string, file: File | undefined) {
    if (!file || !mediaUploadUrl) return
    setUploadErr('')
    setUploadingKey(key)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch(mediaUploadUrl, { method: 'POST', body: form })
      const data = (await res.json().catch(() => ({}))) as { url?: unknown; message?: unknown }
      if (!res.ok || typeof data.url !== 'string') {
        setUploadErr(typeof data.message === 'string' ? data.message : '上传失败')
        return
      }
      setField(key, data.url)
    } catch {
      setUploadErr('网络错误，上传失败')
    } finally {
      setUploadingKey(null)
    }
  }

  // Group fields by optional `group` label while keeping declaration order.
  const groups = new Map<string, Array<[string, ConfigFieldSchema]>>()
  for (const entry of entries) {
    const groupName = entry[1].group || ''
    const list = groups.get(groupName) ?? []
    list.push(entry)
    groups.set(groupName, list)
  }

  return (
    <div className="hc-schema-form">
      {uploadErr ? <p className="hc-error">{uploadErr}</p> : null}
      {[...groups.entries()].map(([groupName, fields]) => (
        <div key={groupName || '_default'} className="hc-schema-group">
          {groupName ? <div className="hc-schema-group-title">{groupName}</div> : null}
          {fields.map(([key, field]) => {
            const current = value[key] !== undefined ? value[key] : defaults[key]
            if (field.type === 'boolean') {
              return (
                <label key={key} className="hc-checkbox hc-schema-field">
                  <input
                    type="checkbox"
                    checked={Boolean(current)}
                    onChange={(e) => setField(key, e.target.checked)}
                  />
                  <span>
                    {field.label}
                    {field.description ? <small className="hc-schema-desc"> · {field.description}</small> : null}
                  </span>
                </label>
              )
            }

            if (field.type === 'textarea') {
              return (
                <label key={key} className="hc-field hc-schema-field">
                  <span>{field.label}</span>
                  <textarea
                    className="hc-input hc-textarea"
                    rows={3}
                    value={typeof current === 'string' ? current : ''}
                    onChange={(e) => setField(key, e.target.value)}
                  />
                  {field.description ? <span className="hc-hint">{field.description}</span> : null}
                </label>
              )
            }

            if (field.type === 'number') {
              const numVal = typeof current === 'number' && Number.isFinite(current) ? current : field.min ?? 0
              const hasRange = field.min !== undefined && field.max !== undefined
              return (
                <label key={key} className="hc-field hc-schema-field">
                  <span>
                    {field.label}
                    {hasRange ? <strong className="hc-schema-num"> ({numVal})</strong> : null}
                  </span>
                  <div className="hc-schema-number-row">
                    {hasRange ? (
                      <input
                        type="range"
                        min={field.min}
                        max={field.max}
                        step={field.step ?? 1}
                        value={numVal}
                        onChange={(e) => setField(key, Number(e.target.value))}
                      />
                    ) : null}
                    <input
                      className="hc-input"
                      type="number"
                      min={field.min}
                      max={field.max}
                      step={field.step ?? 'any'}
                      value={numVal}
                      onChange={(e) => setField(key, Number(e.target.value))}
                    />
                  </div>
                  {field.description ? <span className="hc-hint">{field.description}</span> : null}
                </label>
              )
            }

            if (field.type === 'color') {
              const strVal = typeof current === 'string' && /^#[0-9a-fA-F]{6}$/.test(current) ? current : '#3b82f6'
              return (
                <label key={key} className="hc-field hc-schema-field">
                  <span>{field.label}</span>
                  <div className="hc-schema-color-row">
                    <input
                      type="color"
                      className="hc-color-input"
                      value={strVal}
                      onChange={(e) => setField(key, e.target.value)}
                    />
                    <input
                      className="hc-input"
                      type="text"
                      value={typeof current === 'string' ? current : strVal}
                      onChange={(e) => setField(key, e.target.value)}
                    />
                  </div>
                  {field.description ? <span className="hc-hint">{field.description}</span> : null}
                </label>
              )
            }

            if (field.type === 'select') {
              const opts = field.options ?? []
              return (
                <label key={key} className="hc-field hc-schema-field">
                  <span>{field.label}</span>
                  <select
                    className="hc-input"
                    value={typeof current === 'string' ? current : opts[0]?.value ?? ''}
                    onChange={(e) => setField(key, e.target.value)}
                  >
                    {opts.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {field.description ? <span className="hc-hint">{field.description}</span> : null}
                </label>
              )
            }

            if (field.type === 'image' || field.type === 'audio') {
              const accept = field.type === 'image' ? 'image/*' : 'audio/*'
              return (
                <div key={key} className="hc-field hc-schema-field">
                  <span>{field.label}</span>
                  <input
                    className="hc-input"
                    type="text"
                    placeholder={field.type === 'image' ? '输入图片地址或直接上传' : '输入音频地址或直接上传'}
                    value={typeof current === 'string' ? current : ''}
                    onChange={(e) => setField(key, e.target.value)}
                  />
                  {mediaUploadUrl ? (
                    <label className="hc-text-button hc-schema-upload-btn">
                      {uploadingKey === key ? '上传中…' : `上传${field.type === 'image' ? '图片' : '音频'}`}
                      <input
                        type="file"
                        accept={accept}
                        hidden
                        disabled={uploadingKey === key}
                        onChange={(e) => void handleFileUpload(key, e.target.files?.[0])}
                      />
                    </label>
                  ) : null}
                  {field.description ? <span className="hc-hint">{field.description}</span> : null}
                </div>
              )
            }

            return (
              <label key={key} className="hc-field hc-schema-field">
                <span>{field.label}</span>
                <input
                  className="hc-input"
                  type={field.type === 'url' ? 'url' : 'text'}
                  value={typeof current === 'string' ? current : ''}
                  onChange={(e) => setField(key, e.target.value)}
                />
                {field.description ? <span className="hc-hint">{field.description}</span> : null}
              </label>
            )
          })}
        </div>
      ))}
    </div>
  )
}

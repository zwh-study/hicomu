'use client'

import { useState, type ComponentProps } from 'react'
import type { PortalModule } from '@/lib/types'
import { PortalModuleFields } from './PortalModuleFields'
import { PortalStudioDialog } from './PortalStudioDialog'

type Props = Omit<ComponentProps<typeof PortalModuleFields>, 'draft' | 'update' | 'uploading' | 'onUpload'> & {
  module: PortalModule
  onUpload: (kind: 'image' | 'audio', file: File) => Promise<string>
  onSave: (draft: PortalModule) => Promise<void>
  onCancel: () => void
}

export function PortalModuleSettingsDialog({ module, onUpload, onSave, onCancel, ...fields }: Props) {
  const [draft, setDraft] = useState(module)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  async function upload(kind: 'image' | 'audio', file: File | undefined) {
    if (!file || uploading || saving) return
    setUploading(true)
    setMessage('')
    try {
      const src = await onUpload(kind, file)
      setDraft((previous) => ({ ...previous, config: { ...previous.config, src } }))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '上传失败')
    } finally {
      setUploading(false)
    }
  }

  async function save() {
    if (saving || uploading) return
    setSaving(true)
    setMessage('')
    try {
      await onSave(draft)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败')
      setSaving(false)
    }
  }

  return (
    <PortalStudioDialog title={module.title ?? fields.plugin.name} subtitle="模块设置 · 桌面和手机共用" busy={saving} onCancel={onCancel} footer={<>
      <button type="button" className="hc-text-button" disabled={saving} onClick={onCancel}>取消</button>
      <button type="button" className="hc-button" disabled={saving || uploading} onClick={() => void save()}>{saving ? '保存中…' : '保存设置'}</button>
    </>}>
      <fieldset className="hc-portal-settings-fields" disabled={saving} aria-busy={uploading}>
        <PortalModuleFields {...fields} draft={draft} update={setDraft} uploading={uploading} onUpload={upload} />
      </fieldset>
      {message && <p className="hc-error" role="alert">{message}</p>}
    </PortalStudioDialog>
  )
}

'use client'

import { useEffect, useId, useRef, useState, type ComponentProps } from 'react'
import type { PortalModule } from '@/lib/types'
import { PortalModuleFields } from './PortalModuleFields'

type Props = Omit<ComponentProps<typeof PortalModuleFields>, 'draft' | 'update' | 'uploading' | 'onUpload'> & {
  module: PortalModule
  onUpload: (kind: 'image' | 'audio', file: File) => Promise<string>
  onSave: (draft: PortalModule) => Promise<void>
  onCancel: () => void
}

export function PortalModuleSettingsDialog({ module, onUpload, onSave, onCancel, ...fields }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [draft, setDraft] = useState(module)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const element = dialog.current
    const previous = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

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
    <dialog ref={dialog} className="hc-portal-settings-dialog" aria-labelledby={title}
      onCancel={(event) => { event.preventDefault(); if (!saving) onCancel() }}>
      <div className="hc-portal-settings-window">
        <header className="hc-portal-settings-head">
          <div><span className="hc-hint">模块设置 · 桌面和手机共用</span><h2 id={title}>{module.title ?? fields.plugin.name}</h2></div>
          <button type="button" className="hc-text-button" disabled={saving} aria-label="关闭模块设置" onClick={onCancel}>关闭</button>
        </header>
        <div className="hc-portal-settings-body" aria-busy={saving || uploading}>
          <PortalModuleFields {...fields} draft={draft} update={setDraft} uploading={uploading} onUpload={upload} />
          {message && <p className="hc-error" role="alert">{message}</p>}
        </div>
        <footer className="hc-portal-settings-foot">
          <button type="button" className="hc-text-button" disabled={saving} onClick={onCancel}>取消</button>
          <button type="button" className="hc-button" disabled={saving || uploading} onClick={() => void save()}>{saving ? '保存中…' : '保存设置'}</button>
        </footer>
      </div>
    </dialog>
  )
}

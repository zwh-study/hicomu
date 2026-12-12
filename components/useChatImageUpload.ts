'use client'

import { useCallback, useRef, useState, type ClipboardEvent } from 'react'
import { compressChatImage } from '@/lib/image-compress'
import { MAX_CHAT_IMAGES } from '@/lib/media-url'

/**
 * Pending attachments for one conversation: compress → upload → keep the served URL.
 *
 * The URL is what the message stores. Files are uploaded one at a time so a big batch
 * does not hold nine decoded bitmaps at once on a phone. A failed image does not abort
 * the rest of the batch — the successful ones stay attached and the error says why.
 */
export function useChatImageUpload({
  uploadUrl,
  validateUrl,
}: {
  uploadUrl: string
  /** Confirm the response URL belongs to this conversation's media scope. */
  validateUrl: (url: unknown) => boolean
}) {
  const [images, setImages] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const busyRef = useRef(false)
  const imagesRef = useRef(images)
  imagesRef.current = images

  const addFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || busyRef.current) return
      setError('')

      const remaining = MAX_CHAT_IMAGES - imagesRef.current.length
      if (remaining <= 0) {
        setError(`最多 ${MAX_CHAT_IMAGES} 张图片`)
        return
      }
      const chosen = files.slice(0, remaining)
      if (files.length > chosen.length) setError(`最多 ${MAX_CHAT_IMAGES} 张图片`)

      busyRef.current = true
      setBusy(true)
      try {
        for (const file of chosen) {
          try {
            const prepared = await compressChatImage(file)
            const form = new FormData()
            form.append('file', prepared)
            const res = await fetch(uploadUrl, { method: 'POST', body: form })
            if (!res.ok) {
              setError(res.status === 507 ? '图片空间不足' : '图片上传失败')
              continue
            }
            const data = (await res.json().catch(() => ({}))) as { url?: unknown }
            if (!validateUrl(data.url)) {
              setError('图片上传失败')
              continue
            }
            setImages((current) =>
              current.length >= MAX_CHAT_IMAGES ? current : [...current, data.url as string],
            )
          } catch (cause) {
            setError(
              (cause as Error).message === 'too_large'
                ? '图片太大，换一张试试'
                : '有图片处理失败，换一张试试',
            )
          }
        }
      } finally {
        busyRef.current = false
        setBusy(false)
      }
    },
    [uploadUrl, validateUrl],
  )

  const remove = useCallback((url: string) => {
    setImages((current) => current.filter((item) => item !== url))
  }, [])

  /** Called after a successful send: drop the attachments AND the limit/format notice. */
  const clear = useCallback(() => {
    setImages([])
    setError('')
  }, [])

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      const clipboard = event.clipboardData
      if (!clipboard) return
      const imageFiles: File[] = []
      for (const item of Array.from(clipboard.items ?? [])) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) imageFiles.push(file)
        }
      }
      if (imageFiles.length === 0) {
        for (const file of Array.from(clipboard.files ?? [])) {
          if (file.type.startsWith('image/')) imageFiles.push(file)
        }
      }
      if (imageFiles.length === 0) return
      if (!clipboard.getData('text/plain')) {
        event.preventDefault()
      }
      void addFiles(imageFiles)
    },
    [addFiles],
  )

  return { images, busy, error, addFiles, remove, clear, onPaste }
}

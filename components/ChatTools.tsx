'use client'

import { useRef } from 'react'
import { MAX_CHAT_IMAGES } from '@/lib/media-url'

/**
 * 输入区左下角的三颗按钮：表情 / 图片 / 社区插件。
 *
 * 表情和图片已经接通；社区插件仍是留位（功能没做，禁掉而不是给一个点了没反应的按钮）。
 * 图片按钮自己带一个隐藏的 file input，父组件只需要接 `onFiles`。
 * 表情面板由父组件渲染在 composer 上（向上弹出），这里只管按钮。
 */
export function ChatTools({
  emojiOpen,
  onEmoji,
  onFiles,
  imagesBusy,
  imageCount,
}: {
  emojiOpen: boolean
  onEmoji: () => void
  onFiles: (files: File[]) => void
  imagesBusy: boolean
  imageCount: number
}) {
  const fileRef = useRef<HTMLInputElement | null>(null)

  return (
    <div className="hc-chat-tools" role="toolbar" aria-label="输入工具">
      <button
        type="button"
        className={emojiOpen ? 'hc-chat-tool hc-chat-tool-on' : 'hc-chat-tool'}
        title="表情"
        aria-label="表情"
        aria-expanded={emojiOpen}
        onClick={onEmoji}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8" />
          <circle cx="9" cy="9.8" r=".9" fill="currentColor" stroke="none" />
          <circle cx="15" cy="9.8" r=".9" fill="currentColor" stroke="none" />
        </svg>
      </button>

      <button
        type="button"
        className="hc-chat-tool"
        title={imagesBusy ? '图片处理中…' : '发送图片'}
        aria-label="发送图片"
        disabled={imagesBusy}
        onClick={() => fileRef.current?.click()}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="3.5" y="5" width="17" height="14" rx="2.4" />
          <circle cx="9" cy="10.4" r="1.6" />
          <path d="M4.4 17.6l4.4-4.2 4 3.4 3.2-2.6 3.6 3.2" />
        </svg>
      </button>

      {imageCount > 0 ? (
        <span className="hc-chat-tool-count" aria-label={`已选 ${imageCount} 张，最多 ${MAX_CHAT_IMAGES} 张`}>
          {imageCount}/{MAX_CHAT_IMAGES}
        </span>
      ) : null}

      <button type="button" className="hc-chat-tool" disabled title="社区插件（即将开放）" aria-label="社区插件（即将开放）">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden>
          <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
        </svg>
      </button>

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          // Reset so picking the same file again still fires `change`.
          event.target.value = ''
          if (files.length > 0) onFiles(files)
        }}
      />
    </div>
  )
}

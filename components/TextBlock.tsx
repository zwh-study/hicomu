import { textBlockConfig } from '@/lib/text-block'

/**
 * The `text-block` module's display. Editing lives in the layout studio's per-block
 * settings panel (title/text/alignment/colour), not on the rendered page.
 */
export function TextBlock({
  initialTitle,
  initialConfig,
  showEmpty = false,
}: {
  initialTitle: string
  initialConfig: Record<string, unknown>
  /** The layout studio shows a placeholder for an empty block so it stays selectable. */
  showEmpty?: boolean
}) {
  const config = textBlockConfig(initialConfig)
  const title = initialTitle.trim()
  if (!config.text && !title) {
    if (!showEmpty) return null
    return (
      <section className="hc-card hc-text-block">
        <p className="hc-hint">空文字块：在块上的「设置」里填写文字。</p>
      </section>
    )
  }

  const style = {
    textAlign: config.align,
    ...(config.color ? { color: config.color } : {}),
  } as React.CSSProperties

  return (
    <section className="hc-card hc-text-block">
      {title ? (
        <h3
          className="hc-text-block-title"
          style={{ ...style, fontSize: `${Math.max(16, config.size + 2)}px` }}
        >
          {title}
        </h3>
      ) : null}
      {config.text ? (
        <div
          className="hc-text-block-body"
          style={{ ...style, fontSize: `${config.size}px` }}
        >
          {config.text}
        </div>
      ) : null}
    </section>
  )
}

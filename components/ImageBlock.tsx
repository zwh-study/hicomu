import { imageBlockConfig } from '@/lib/image-block'
import { isCommunityMediaUrl } from '@/lib/media-url'

/** Display-only image module. Upload/edit lives in the layout studio's block settings. */
export function ImageBlock({
  spaceId,
  initialConfig,
  showEmpty = false,
}: {
  spaceId: string
  initialConfig: Record<string, unknown>
  showEmpty?: boolean
}) {
  const config = imageBlockConfig(initialConfig)
  const src = isCommunityMediaUrl(config.src, spaceId) ? config.src : null
  if (!src) {
    if (!showEmpty) return null
    return (
      <section className="hc-card hc-image-block">
        <p className="hc-hint">空图片块：在块上的「设置」里上传图片。</p>
      </section>
    )
  }

  return (
    <figure className="hc-card hc-image-block">
      <img src={src} alt={config.alt} loading="lazy" data-hc-lightbox />
      {config.caption ? <figcaption className="hc-image-caption">{config.caption}</figcaption> : null}
    </figure>
  )
}

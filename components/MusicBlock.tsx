import { musicBlockConfig } from '@/lib/music-block'
import { isAudioMediaUrl } from '@/lib/media-url'

/**
 * Display-only music module. Upload/edit lives in the layout studio's block settings.
 * Native `<audio controls>` is deliberate: it is keyboard/screen-reader accessible,
 * works on every phone, and cannot fight the browser's autoplay policy.
 */
export function MusicBlock({
  spaceId,
  initialConfig,
  showEmpty = false,
}: {
  spaceId: string
  initialConfig: Record<string, unknown>
  showEmpty?: boolean
}) {
  const config = musicBlockConfig(initialConfig)
  const src = isAudioMediaUrl(config.src, spaceId) ? config.src : null
  if (!src) {
    if (!showEmpty) return null
    return (
      <section className="hc-card hc-music-block">
        <p className="hc-hint">空音乐块：在块上的「设置」里上传音乐。</p>
      </section>
    )
  }

  return (
    <section className="hc-card hc-music-block">
      <div className="hc-music-head">
        <span className="hc-music-note" aria-hidden="true">
          ♪
        </span>
        <span className="hc-music-meta">
          <span className="hc-music-title">{config.title || '音乐'}</span>
          {config.artist ? <span className="hc-music-artist">{config.artist}</span> : null}
        </span>
      </div>
      <audio className="hc-music-audio" controls preload="metadata" src={src} />
    </section>
  )
}

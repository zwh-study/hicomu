/**
 * User avatars live under /api/avatars; community logos under that community's own
 * /api/media scope. Both are our own routes; anything else is never rendered.
 */
const AVATAR_URL_RE = /^\/(?:api\/avatars\/[a-f0-9-]+|api\/media\/[0-9a-f-]{36}\/[a-f0-9-]+)\.(png|jpg|webp|gif)$/i

/**
 * The one avatar renderer. Identity is the same everywhere: the uploaded image if there
 * is one, otherwise the user's chosen colour with the first character of their display
 * name. Never a per-surface neutral placeholder.
 */
export function Avatar({
  name,
  color,
  image,
  size,
  className,
}: {
  name: string
  color?: string | null
  image?: string | null
  /** Pixel box size; omit to use the stylesheet's 34px default. */
  size?: number
  className?: string
}) {
  const safeImage = typeof image === 'string' && AVATAR_URL_RE.test(image) ? image : null
  return (
    <span
      className={className ? `hc-avatar ${className}` : 'hc-avatar'}
      style={{ background: color ?? '#64748b', ...(size ? { width: size, height: size } : {}) }}
      aria-hidden="true"
    >
      {safeImage ? <img src={safeImage} alt="" /> : name.slice(0, 1).toUpperCase()}
    </span>
  )
}

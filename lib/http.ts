export function json(data: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
}

export function apiError(code: string, message: string, status = 400): Response {
  return json({ error: code, message }, { status })
}

export function assertSameOrigin(request: Request): void {
  if (process.env.NODE_ENV === 'test') return
  const origin = request.headers.get('origin')
  // A missing Origin is allowed: same-origin form posts and some clients omit it, and the
  // SameSite=Lax cookie is the backstop. Scheme is intentionally not compared.
  if (!origin) return
  const host = request.headers.get('host')
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  if (!host && !forwardedHost) throw new Error('forbidden_origin')
  const allowed = new URL(origin).host
  if (allowed !== host && allowed !== forwardedHost) throw new Error('forbidden_origin')
}

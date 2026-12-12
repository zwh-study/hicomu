import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { sessionSecret } from './auth'

/**
 * Unforgeable Host Action Gate for high-risk plugin writes (`chat.send`, `dm.send`, etc.).
 *
 * Flow:
 *   1. Plugin calls `hic.chat.send(...)` or `hic.dm.send(...)` inside the opaque-origin iframe.
 *   2. The host `CommunityPluginFrame` intercepts the call and opens a native confirmation
 *      card showing the exact plugin name, target recipients, and message body.
 *   3. Only after the human clicks "确认发送", the host requests a short-lived, single-use,
 *      HMAC-signed token from `POST /api/plugins/action-gate`, bound to
 *      `{ actor, spaceId, pluginId, method, payloadHash }`.
 *   4. `runPluginCall` verifies and consumes the token before executing the write, so a
 *      plugin can never silently send or swap message recipients/content after confirmation.
 */

export const ACTION_GATE_METHODS = new Set(['chat.send', 'dm.send'])
export const ACTION_GATE_TTL_MS = 2 * 60 * 1000
export const MAX_DM_BATCH_RECIPIENTS = 20

const usedNonces = new Map<string, number>()

function pruneUsedNonces(now: number): void {
  if (usedNonces.size < 200) return
  for (const [nonce, exp] of usedNonces) {
    if (exp <= now) usedNonces.delete(nonce)
  }
}

export function hashActionPayload(method: string, params: Record<string, unknown>): string {
  const canonical =
    method === 'chat.send'
      ? { body: typeof params.body === 'string' ? params.body.trim() : '' }
      : method === 'dm.send'
        ? {
            to: Array.isArray(params.to)
              ? params.to.filter((x): x is string => typeof x === 'string')
              : typeof params.to === 'string'
                ? [params.to]
                : [],
            body: typeof params.body === 'string' ? params.body.trim() : '',
          }
        : params
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

export interface ActionGateClaims {
  actor: string
  spaceId: string
  pluginId: string
  method: string
  payloadHash: string
  nonce: string
  exp: number
}

export function signActionGateToken(input: {
  actor: string
  spaceId: string
  pluginId: string
  method: string
  params: Record<string, unknown>
  now?: number
}): string {
  const now = input.now ?? Date.now()
  const claims: ActionGateClaims = {
    actor: input.actor,
    spaceId: input.spaceId,
    pluginId: input.pluginId,
    method: input.method,
    payloadHash: hashActionPayload(input.method, input.params),
    nonce: randomBytes(12).toString('hex'),
    exp: now + ACTION_GATE_TTL_MS,
  }
  const encoded = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const sig = createHmac('sha256', sessionSecret()).update(`ag:${encoded}`).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifyAndConsumeActionGateToken(input: {
  token: string
  actor: string
  spaceId: string
  pluginId: string
  method: string
  params: Record<string, unknown>
  now?: number
}): boolean {
  const now = input.now ?? Date.now()
  const [encoded, sig] = input.token.split('.')
  if (!encoded || !sig) return false
  const expected = createHmac('sha256', sessionSecret()).update(`ag:${encoded}`).digest('base64url')
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return false
  }
  try {
    const claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ActionGateClaims
    if (claims.exp <= now) return false
    if (claims.actor !== input.actor) return false
    if (claims.spaceId !== input.spaceId) return false
    if (claims.pluginId !== input.pluginId) return false
    if (claims.method !== input.method) return false
    if (claims.payloadHash !== hashActionPayload(input.method, input.params)) return false
    if (!claims.nonce || usedNonces.has(claims.nonce)) return false
    pruneUsedNonces(now)
    usedNonces.set(claims.nonce, claims.exp)
    return true
  } catch {
    return false
  }
}

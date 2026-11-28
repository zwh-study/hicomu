import type { MessageRef } from './types'
import { QUOTE_EXCERPT_MAX } from './dm'

/**
 * Validate a quote snapshot arriving from a client.
 *
 * The quote is a COPY stored on the new message, so it is attacker-supplied text that
 * will be rendered next to someone else's message. Three rules keep that honest:
 *   · every field must be a string of bounded length (no giant payloads, no objects);
 *   · the excerpt is flattened and clamped here, not trusted from the client;
 *   · the id must look like one of ours, so "jump to original" cannot be pointed at
 *     an arbitrary path.
 *
 * Returns `undefined` when there is no quote at all, the validated ref when there is,
 * and the literal 'invalid' when it is present but malformed.
 */
export function parseQuote(raw: unknown): MessageRef | undefined | 'invalid' {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object') return 'invalid'
  const { id, author, excerpt } = raw as { id?: unknown; author?: unknown; excerpt?: unknown }
  if (typeof id !== 'string' || !/^[0-9a-fA-F-]{8,64}$/.test(id)) return 'invalid'
  if (typeof author !== 'string' || !author.trim()) return 'invalid'
  if (typeof excerpt !== 'string') return 'invalid'
  const author2 = author.trim().slice(0, 64)
  const excerpt2 = excerpt.replace(/\s+/g, ' ').trim().slice(0, QUOTE_EXCERPT_MAX)
  if (!excerpt2) return 'invalid'
  return { id, author: author2, excerpt: excerpt2 }
}

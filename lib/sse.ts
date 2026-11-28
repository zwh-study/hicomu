/**
 * SSE heartbeat for HiComu's streams.
 *
 * Same reason as HC's: every hop on the path (campus gateways, NAT, reverse proxies)
 * times out idle TCP connections at 30-120s, which kills a quiet stream. EventSource
 * reconnects automatically, but during the gap the UI shows a stale badge.
 *
 * The heartbeat is an SSE COMMENT line (starting with `:`): EventSource ignores it
 * completely, so it costs nothing but proves the connection is alive.
 */

const HEARTBEAT_MS = 20_000

const PING = new TextEncoder().encode(': ping\n\n')

/**
 * Start the heartbeat. Returns the stop function; the stream's `cancel` calls it.
 *
 * `onDead` fires only when `enqueue` throws — that means this stream is gone (client
 * disconnected, controller closed). Stopping the timer there keeps dead connections
 * from leaving a spinning interval behind.
 */
export function startHeartbeat(
  controller: ReadableStreamDefaultController<Uint8Array>,
  onDead: () => void,
): () => void {
  const timer = setInterval(() => {
    try {
      controller.enqueue(PING)
    } catch {
      clearInterval(timer)
      onDead()
    }
  }, HEARTBEAT_MS)
  return () => clearInterval(timer)
}

/** Encode one named event. `data` must already be JSON-ready. */
export function encodeEvent(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

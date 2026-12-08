import { randomUUID } from 'node:crypto'

const globalForBoot = globalThis as typeof globalThis & { __hicomuBootId?: string }

/**
 * Unique identifier for the current Node.js server process lifetime.
 * Changes whenever the site restarts so online clients can show a refresh countdown.
 */
export const SERVER_BOOT_ID: string = (globalForBoot.__hicomuBootId ??= randomUUID())

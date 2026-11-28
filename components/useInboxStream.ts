'use client'

import { useEffect, useState } from 'react'
import type { Conversation } from '@/lib/inbox'

/**
 * Live inbox state over SSE.
 *
 * The server pushes a full snapshot whenever anything the UI renders changes; the client
 * just replaces its state. No merge logic, nothing to drift — the bug class where a read
 * mark lands but the badge never clears lived exactly in that kind of merge code.
 *
 * Falls back to nothing on error: the server-rendered list stays visible, and
 * EventSource retries on its own.
 */
export function useInboxStream(initial: Conversation[], initialUnread: number) {
  const [conversations, setConversations] = useState(initial)
  const [unread, setUnread] = useState(initialUnread)

  useEffect(() => {
    const source = new EventSource('/api/inbox/stream')
    source.addEventListener('inbox', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          conversations: Conversation[]
          unread: number
        }
        setConversations(data.conversations)
        setUnread(data.unread)
      } catch {
        // A malformed frame is skipped; the next snapshot replaces everything anyway.
      }
    })
    return () => source.close()
  }, [])

  return { conversations, unread }
}

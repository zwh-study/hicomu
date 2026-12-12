'use client'

import { useEffect } from 'react'

/** Clear the Q&A "new" markers after the default list has actually rendered. */
export function MarkQaSeen({ spaceId }: { spaceId: string }) {
  useEffect(() => {
    void fetch(`/api/communities/${spaceId}/qa/seen`, { method: 'POST' }).catch(() => {})
  }, [spaceId])
  return null
}

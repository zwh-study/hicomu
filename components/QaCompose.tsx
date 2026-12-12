'use client'

import { useState } from 'react'
import { QaAskForm } from './QaAskForm'

/** HC-style ask flow: the compose key opens an overlay instead of a separate page. */
export function QaCompose({
  spaceId,
  slug,
  supportsPublic,
}: {
  spaceId: string
  slug: string
  supportsPublic: boolean
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" className="hc-compose" onClick={() => setOpen(true)}>
        <span className="hc-compose-icon" aria-hidden="true">
          ✏️
        </span>
        <span className="hc-compose-hint">想问点什么？可以匿名提问</span>
      </button>

      {open ? (
        <div className="hc-qa-ask-mask" onClick={() => setOpen(false)}>
          <div
            className="hc-qa-ask-panel"
            role="dialog"
            aria-modal="true"
            aria-label="提问"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="hc-qa-ask-head">
              <h2>提问</h2>
              <button
                type="button"
                className="hc-qa-ask-close"
                aria-label="关闭"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </header>
            <QaAskForm spaceId={spaceId} slug={slug} supportsPublic={supportsPublic} />
          </div>
        </div>
      ) : null}
    </>
  )
}

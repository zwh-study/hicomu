'use client'

import { useState } from 'react'
import { NewDMForm } from './NewDMForm'

/**
 * A "+" in the messages header that opens the new-conversation form in a sheet.
 *
 * The form is unchanged; what changed is that it no longer occupies half the page when
 * nobody is starting a conversation. Modelled on HC's "+" button for the same reason.
 */
export function NewDMButton({
  contacts,
}: {
  contacts: { username: string; displayName: string; avatarColor: string; avatarImage: string | null }[]
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        className="hc-icon-button"
        aria-label="新建私聊"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        +
      </button>
      {open ? (
        <div className="hc-sheet-backdrop" onClick={() => setOpen(false)}>
          <div
            className="hc-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="新建私聊"
            onClick={(event) => event.stopPropagation()}
          >
            <NewDMForm
              contacts={contacts}
              onDone={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}
    </>
  )
}

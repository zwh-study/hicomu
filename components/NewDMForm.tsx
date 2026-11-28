'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'

const MAX_BODY = 4000

/** The API answers `{error, message}` — `message` is the readable text, never the code. */
async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: unknown }
    if (typeof data.message === 'string' && data.message) return data.message
  } catch {
    // Non-JSON body — keep the fallback.
  }
  return fallback
}

/**
 * Start a brand-new conversation. `POST /api/dm` only allows this when the two users
 * already share a (non-hidden) community or a DM relation exists, so a rejection is a
 * normal outcome, not a bug: it is shown verbatim with a hint about how to fix it.
 */
export function NewDMForm({
  contacts,
  onDone,
}: {
  contacts: { username: string; displayName: string }[]
  /** Called after a successful send, so a host sheet can close itself. */
  onDone?: () => void
}) {
  const [to, setTo] = useState('')
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const router = useRouter()

  async function send(event: FormEvent) {
    event.preventDefault()
    if (sending || !to || !body.trim()) return
    setError('')
    setSending(true)
    try {
      const res = await fetch('/api/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to, body }),
      })
      if (!res.ok) {
        // Keep the text so a retry does not lose what was typed.
        setError(await errorText(res, '发送失败，请稍后再试'))
        return
      }
      setBody('')
      // The new thread now exists in the server-rendered list.
      router.refresh()
      onDone?.()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="hc-card">
      <h2 className="hc-section-title">新建私聊</h2>
      <form className="hc-newdm" onSubmit={send}>
        <select
          className="hc-input"
          value={to}
          onChange={(event) => setTo(event.target.value)}
          aria-label="选择联系人"
        >
          <option value="">选择联系人…</option>
          {contacts.map((contact) => (
            <option key={contact.username} value={contact.username}>
              {contact.displayName}
            </option>
          ))}
        </select>
        <input
          className="hc-input"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="第一句话…"
          aria-label="消息内容"
          maxLength={MAX_BODY}
        />
        <p className="hc-hint">只能给同一个社区里的成员发私聊；发过之后就会出现在上面的列表里。</p>
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="hc-composer-row">
          <button className="hc-button" type="submit" disabled={sending || !to || !body.trim()}>
            {sending ? '发送中…' : '发送'}
          </button>
        </div>
      </form>
    </section>
  )
}

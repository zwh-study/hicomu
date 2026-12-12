'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Avatar } from './Avatar'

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

type Contact = { username: string; displayName: string; avatarColor: string; avatarImage: string | null }

/**
 * Start a brand-new conversation.
 *
 * No first message: choosing a person opens the thread and jumps straight into it —
 * "new chat" is an intent, not a sentence. The contact list is rendered by us (rows with
 * the same avatar baseline as everywhere else) instead of a native `<select>`, whose
 * OS picker can't show avatars and looks different on every device.
 *
 * `POST /api/dm/create` only allows this when the two users already share a (non-hidden)
 * community or a DM relation exists, so a rejection is a normal outcome, not a bug: it
 * is shown verbatim with a hint about how to fix it.
 */
export function NewDMForm({
  contacts,
  onDone,
}: {
  contacts: Contact[]
  /** Called after a successful open, so a host sheet can close itself. */
  onDone?: () => void
}) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const router = useRouter()

  const needle = query.trim().toLowerCase()
  const visible = needle
    ? contacts.filter(
        (contact) =>
          contact.displayName.toLowerCase().includes(needle) ||
          contact.username.toLowerCase().includes(needle),
      )
    : contacts

  async function open(contact: Contact) {
    if (busy) return
    setBusy(contact.username)
    setError('')
    try {
      const res = await fetch('/api/dm/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: contact.username }),
      })
      if (!res.ok) {
        setError(await errorText(res, '创建失败，请稍后再试'))
        return
      }
      const data = (await res.json()) as { threadId?: unknown }
      if (typeof data.threadId !== 'string') {
        setError('创建失败，请稍后再试')
        return
      }
      onDone?.()
      router.push(`/messages/${data.threadId}`)
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="hc-card">
      <h2 className="hc-section-title">新建私聊</h2>
      <input
        className="hc-input"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="搜索联系人"
        aria-label="搜索联系人"
      />
      <div className="hc-contact-list" role="listbox" aria-label="联系人">
        {visible.map((contact) => (
          <button
            key={contact.username}
            type="button"
            role="option"
            aria-selected="false"
            className="hc-contact-row"
            disabled={busy !== null}
            onClick={() => void open(contact)}
          >
            <Avatar
              name={contact.displayName}
              color={contact.avatarColor}
              image={contact.avatarImage}
            />
            <span className="hc-contact-name">{contact.displayName}</span>
            <span className="hc-contact-username">HC号：{contact.username}</span>
            {busy === contact.username ? <span className="hc-contact-busy">打开中…</span> : null}
          </button>
        ))}
        {visible.length === 0 ? <p className="hc-hint">没有找到联系人</p> : null}
      </div>
      <p className="hc-hint">只能给同一个社区里的成员发私聊；发过之后就会出现在消息列表里。</p>
      {error ? (
        <p className="hc-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}

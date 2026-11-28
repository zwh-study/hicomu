'use client'

import { useActionState, useState } from 'react'
import { createHomeAction, type CreateHomeState } from '@/lib/actions/home'

/**
 * Create the user's home. One per account; the slug shares the community namespace.
 *
 * The submit path is a Server Action (not a fetch) on purpose: its `revalidatePath('/me')`
 * is what invalidates the client Router Cache, so going back to 我的 after creating a
 * home shows the new row instead of the stale create form. M1.5 only needs the
 * container; the home portal and its plugins come in M2.5.
 */
export function CreateHomeForm({ defaultName, defaultSlug }: { defaultName: string; defaultSlug: string }) {
  const [name, setName] = useState(defaultName)
  const [slug, setSlug] = useState(defaultSlug)
  const [visibility, setVisibility] = useState<'self' | 'friends' | 'public'>('self')
  const [state, formAction, pending] = useActionState<CreateHomeState, FormData>(createHomeAction, {})

  return (
    <section className="hc-card">
      <h2 className="hc-section-title">我的家</h2>
      <p className="hc-hint">每个账号一个家。家和社区用同一套容器，只是家没有成员表。</p>
      <form className="hc-form hc-home-form" action={formAction}>
        <label className="hc-field">
          <span>家的名字</span>
          <input
            className="hc-input"
            name="name"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
            placeholder="我的家"
          />
        </label>
        <label className="hc-field">
          <span>地址</span>
          <span className="hc-home-slug">
            <span className="hc-hint">/h/</span>
            <input
              className="hc-input"
              name="slug"
              value={slug}
              maxLength={32}
              onChange={(event) => setSlug(event.target.value)}
              placeholder="letters-numbers-dash"
            />
          </span>
        </label>
        <label className="hc-field">
          <span>谁可以看</span>
          <select
            className="hc-input"
            name="visibility"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as 'self' | 'friends' | 'public')}
          >
            <option value="self">仅自己</option>
            <option value="friends">朋友（有私聊关系的人）</option>
            <option value="public">公开</option>
          </select>
        </label>
        {state.error ? (
          <p className="hc-error" role="alert">
            {state.error}
          </p>
        ) : null}
        <button className="hc-button" type="submit" disabled={pending || !slug.trim()}>
          {pending ? '创建中…' : '创建我的家'}
        </button>
      </form>
    </section>
  )
}

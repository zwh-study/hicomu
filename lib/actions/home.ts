'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { createHome } from '@/lib/communities'
import type { HomeVisibility } from '@/lib/types'

export type CreateHomeState = { error?: string }

/**
 * Create the signed-in user's home from the Me page.
 *
 * A Server Action, not a fetch to `/api/homes`: only an action's revalidation
 * propagates into the client Router Cache. The Me page was cached before the home
 * existed, so after creating it and going back, the cached page still showed the
 * create form — `revalidatePath('/me')` is what makes the back navigation render the
 * new "我的家" row without a manual refresh.
 */
export async function createHomeAction(
  _previous: CreateHomeState,
  formData: FormData,
): Promise<CreateHomeState> {
  const user = await requireUser()
  const slug = String(formData.get('slug') ?? '').trim().toLowerCase()
  const name = String(formData.get('name') ?? '').trim()
  const rawVisibility = formData.get('visibility')
  const visibility: HomeVisibility =
    rawVisibility === 'friends' || rawVisibility === 'public' ? rawVisibility : 'self'

  let home
  try {
    home = await createHome({
      owner: user.username,
      slug,
      name: name || undefined,
      visibility,
    })
  } catch (error) {
    const code = (error as Error).message
    if (code === 'invalid_slug') return { error: '地址只能用 3-32 位小写字母、数字或连字符' }
    if (code === 'invalid_name') return { error: '名字要 2-40 个字' }
    if (code === 'slug_taken') return { error: '这个地址已被占用' }
    if (code === 'home_exists') return { error: '你已经有自己的家了' }
    return { error: '创建失败，请稍后再试' }
  }

  // Invalidate the cached Me page before leaving it; otherwise the back button shows
  // the stale "create home" form.
  revalidatePath('/me')
  revalidatePath(`/h/${home.slug}`)
  redirect(`/h/${home.slug}`)
}

import type { Metadata } from 'next'
import { LoginForm } from '@/components/LoginForm'

export const metadata: Metadata = { title: '登录 · HiComu' }

/** Native-form failures come back as a code; the client-fetch path uses the API message. */
const ERROR_MESSAGES: Record<string, string> = {
  invalid_input: '请输入 HC号和密码',
  invalid_credentials: 'HC号/用户名或密码错误',
  ambiguous_login: '用户名重名，请用 HC号登录',
  too_many_attempts: '尝试次数过多，请稍后再试',
  forbidden_origin: '来源不合法',
  internal_error: '登录失败，请稍后再试',
}

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

/**
 * Unauthenticated page, outside the `(app)` shell: no bottom tabs, no community skin.
 * No auth check here on purpose — `(app)/layout.tsx` is the gate for signed-in screens,
 * and a signed-in visitor who reaches /login simply logs in again.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; u?: string | string[] }>
}) {
  const params = await searchParams
  const code = first(params.error)
  return (
    <main className="hc-auth">
      <LoginForm
        initialError={code ? (ERROR_MESSAGES[code] ?? '登录失败，请稍后再试') : ''}
        initialUsername={first(params.u).slice(0, 64)}
      />
    </main>
  )
}

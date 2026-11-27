import type { Metadata } from 'next'
import { LoginForm } from '@/components/LoginForm'

export const metadata: Metadata = { title: '登录 · HiComu' }

/**
 * Unauthenticated page, outside the `(app)` shell: no bottom tabs, no community skin.
 * No auth check here on purpose — `(app)/layout.tsx` is the gate for signed-in screens,
 * and a signed-in visitor who reaches /login simply logs in again.
 */
export default function LoginPage() {
  return (
    <main className="hc-auth">
      <LoginForm />
    </main>
  )
}

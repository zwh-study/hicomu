import type { Metadata } from 'next'
import { RegisterForm } from '@/components/RegisterForm'

export const metadata: Metadata = { title: '注册 · HiComu' }

/** Unauthenticated page, outside the `(app)` shell. Registration is invite-gated. */
export default function RegisterPage() {
  return (
    <main className="hc-auth">
      <RegisterForm />
    </main>
  )
}

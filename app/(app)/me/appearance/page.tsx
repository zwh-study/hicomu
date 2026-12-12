import { redirect } from 'next/navigation'

/** Appearance moved into 设置; keep the old link working. */
export default function AppearancePage() {
  redirect('/me/settings')
}

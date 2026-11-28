import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { AppearanceForm } from '@/components/AppearanceForm'

/** 设置: appearance (theme/density) and the 探索 feed switch. */
export default async function SettingsPage() {
  const user = await requireUser()
  const prefs = await getPrefs(user.username)
  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href="/me">
          ← 我的
        </Link>
      </div>
      <h1 className="hc-page-title">设置</h1>
      <AppearanceForm initial={prefs} />
    </section>
  )
}

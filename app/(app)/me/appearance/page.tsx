import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { getPrefs } from '@/lib/prefs'
import { AppearanceForm } from '@/components/AppearanceForm'

/** Personal appearance: explicit theme + density. Saved one field at a time. */
export default async function AppearancePage() {
  const user = await requireUser()
  const prefs = await getPrefs(user.username)
  return (
    <section>
      <div className="hc-page-head">
        <Link className="hc-back" href="/me">
          ← 我的
        </Link>
      </div>
      <h1 className="hc-page-title">外观</h1>
      <AppearanceForm initial={prefs} />
    </section>
  )
}

import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { getHomeBySlug } from '@/lib/communities'
import { homeAccess } from '@/lib/visibility'
import { BackLink } from '@/components/BackLink'
import { HomeSettings } from '@/components/HomeSettings'

/**
 * Owner-only home settings (name/intro/privacy). Module layout, plugins and theme are on
 * `/h/<slug>/settings/layout`; anyone else gets the same 404 as a bad slug.
 */
export default async function HomeSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser()
  const { slug } = await params
  const home = await getHomeBySlug(slug)
  if (!home || home.hiddenAt) notFound()
  if ((await homeAccess(home, user)) !== 'owner') notFound()

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback={`/h/${home.slug}`} label={home.name} />
      </div>
      <h1 className="hc-page-title">家的设置</h1>
      <HomeSettings home={home} />
    </section>
  )
}

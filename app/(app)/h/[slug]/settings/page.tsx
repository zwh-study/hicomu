import Link from 'next/link'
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
      <section className="hc-card">
        <h2 className="hc-section-title">装扮与插件</h2>
        <p className="hc-hint">调整主页布局、背景皮肤与动态层，或从公共插件库安装大家创作的小部件。</p>
        <div className="hc-form-actions">
          <Link className="hc-button" href={`/h/${home.slug}/settings/layout`}>
            打开装扮与插件 →
          </Link>
          <Link className="hc-text-button" href="/plugins">
            逛公共插件库 →
          </Link>
        </div>
      </section>
      <HomeSettings home={home} />
    </section>
  )
}

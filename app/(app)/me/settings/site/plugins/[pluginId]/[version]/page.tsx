import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { isSiteAdmin } from '@/lib/users'
import {
  getCommunityPluginCode,
  getCommunityPluginRecord,
} from '@/lib/community-plugins'
import { BackLink } from '@/components/BackLink'
import CommunityPluginFrame from '@/components/CommunityPluginFrame'

/**
 * Site-admin review preview. The package is loaded server-side and run in the same
 * sandbox as production, but with host API calls disabled: reviewing code must never
 * mutate a real community's data.
 */
export default async function PluginReviewPreviewPage({
  params,
}: {
  params: Promise<{ pluginId: string; version: string }>
}) {
  const user = await requireUser()
  if (!isSiteAdmin(user)) notFound()

  const { pluginId, version } = await params
  const record = await getCommunityPluginRecord(pluginId)
  if (!record) notFound()
  const code = await getCommunityPluginCode(pluginId, version)
  if (!code) notFound()

  return (
    <section>
      <div className="hc-page-head">
        <BackLink fallback="/me/settings/site" label="站点管理" />
      </div>
      <h1 className="hc-page-title">
        {record.manifest.name} · v{version}
      </h1>
      <p className="hc-hint">审核预览：接口调用已关闭，只能看界面和脚本效果。</p>
      <CommunityPluginFrame
        className="hc-plugin-frame"
        html={code}
        title={`${record.manifest.name} v${version}`}
        allowApi={false}
      />
    </section>
  )
}

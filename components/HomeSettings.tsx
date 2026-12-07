'use client'

import Link from 'next/link'
import type { Space } from '@/lib/types'

/**
 * The owner's home settings entry. Basic info (name, intro, privacy), module layout,
 * plugins and theme all live on `/h/<slug>/settings/layout`.
 */
export function HomeSettings({ home }: { home: Space }) {
  return (
    <div className="hc-settings">
      <section className="hc-card">
        <h2 className="hc-section-title">主页布局与主题</h2>
        <p className="hc-hint">
          拖拽模块、实时预览；家的基本信息（名称、简介、可见性）和主题色都在这里设置。
        </p>
        <Link className="hc-button" href={`/h/${home.slug}/settings/layout`}>
          打开布局与主题 →
        </Link>
      </section>
    </div>
  )
}

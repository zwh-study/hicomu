'use client'

import { useSyncExternalStore, type ComponentProps, type ReactNode } from 'react'
import { PORTAL_COLUMNS, resolvePortalPlacements } from '@/lib/portal-layout'
import type { PortalDevice, PortalLayouts, PortalPlacement } from '@/lib/types'
import { PortalModuleView } from './PortalModules'

const mediaQuery = '(max-width: 767px)'
function subscribe(listener: () => void) {
  const media = window.matchMedia(mediaQuery)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}
const browserDevice = (): PortalDevice => window.matchMedia(mediaQuery).matches ? 'mobile' : 'desktop'
const serverDevice = (): PortalDevice => 'desktop'

export type PortalGridProps = Omit<ComponentProps<typeof PortalModuleView>, 'module' | 'stream' | 'presentation'> & {
  layouts: PortalLayouts
  modules: ComponentProps<typeof PortalModuleView>['module'][]
  streams: NonNullable<ComponentProps<typeof PortalModuleView>['stream']>[]
  device?: PortalDevice
  renderControls?: (placement: PortalPlacement) => ReactNode
  selectedId?: string | null
  onSelectModule?: (id: string) => void
}

export function PortalGrid({ layouts, modules, streams, device, renderControls, selectedId, onSelectModule, ...view }: PortalGridProps) {
  const viewportDevice = useSyncExternalStore(subscribe, browserDevice, serverDevice)
  const active = device ?? viewportDevice
  const items = resolvePortalPlacements(layouts[active], modules)
  const byId = new Map(streams.map((stream) => [stream.moduleId, stream]))
  return (
    <div className="hc-portal-grid" data-portal-device={active}
      style={{ gridTemplateColumns: `repeat(${PORTAL_COLUMNS[active]}, minmax(0, 1fr))` }}>
      {items.map(({ module, placement }) => (
        <div key={module.id} className="hc-portal-grid-cell" data-module-id={module.id}
          data-selected={renderControls ? selectedId === module.id : undefined}
          onClick={onSelectModule ? (event) => {
            if (!(event.target as Element).closest('button, a, input, select, textarea, audio, video')) onSelectModule(module.id)
          } : undefined}
          style={{ gridColumn: `${placement.x + 1} / span ${placement.w}`, gridRow: `${placement.y + 1} / span ${placement.h}` }}>
          {renderControls?.(placement)}
          <PortalModuleView {...view} module={module} stream={byId.get(module.id)} presentation={placement.presentation} />
        </div>
      ))}
    </div>
  )
}

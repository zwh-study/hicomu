'use client'

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { inferGradientTone, resolveSpaceVisual } from '@/lib/skin-tone'
import type {
  SpaceBackdropConfig,
  SpaceKind,
  SpaceOverlayConfig,
  SpaceSkinConfig,
} from '@/lib/types'
import CommunityPluginFrame from './CommunityPluginFrame'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export interface SerializedPluginRuntime {
  pluginId: string
  name: string
  code: string
  libSources: string[]
  embedDomains: string[]
}

const SpaceLayerOverrideContext = createContext<{
  acquire: () => () => void
} | null>(null)

const CLEAN_VIEW_KEY = 'hicomu-clean-view-spaces'

function readCleanSpaces(): Set<string> {
  try {
    const raw = localStorage.getItem(CLEAN_VIEW_KEY)
    if (!raw) return new Set()
    const arr = JSON.parse(raw) as unknown
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function writeCleanSpaces(set: Set<string>): void {
  try {
    localStorage.setItem(CLEAN_VIEW_KEY, JSON.stringify([...set]))
  } catch {
    // Private browsing: skip persistence.
  }
}

function useOverlayHotkeys(
  overlays: SpaceOverlayConfig[],
  onTrigger: (overlayId: string) => void,
  disabled: boolean,
) {
  useEffect(() => {
    if (disabled) return
    const hotkeyOverlays = overlays.filter((o) => o.enabled && o.trigger === 'hotkey' && o.hotkey)
    if (hotkeyOverlays.length === 0) return

    const KONAMI = [
      'arrowup',
      'arrowup',
      'arrowdown',
      'arrowdown',
      'arrowleft',
      'arrowright',
      'arrowleft',
      'arrowright',
      'b',
      'a',
    ]
    let seq: string[] = []

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      const keyLower = event.key.toLowerCase()
      seq.push(keyLower)
      if (seq.length > KONAMI.length) seq = seq.slice(-KONAMI.length)

      for (const overlay of hotkeyOverlays) {
        const spec = (overlay.hotkey ?? '').trim().toLowerCase()
        if (!spec) continue
        if (spec === 'konami') {
          if (seq.length === KONAMI.length && KONAMI.every((k, i) => seq[i] === k)) {
            seq = []
            onTrigger(overlay.id)
          }
          continue
        }
        const parts = spec.split('+').map((s) => s.trim())
        const wantCtrl = parts.includes('ctrl') || parts.includes('control')
        const wantAlt = parts.includes('alt')
        const wantShift = parts.includes('shift')
        const wantMeta = parts.includes('meta') || parts.includes('cmd')
        const mainKey = parts.find(
          (p) => !['ctrl', 'control', 'alt', 'shift', 'meta', 'cmd'].includes(p),
        )
        if (
          mainKey &&
          keyLower === mainKey &&
          event.ctrlKey === wantCtrl &&
          event.altKey === wantAlt &&
          event.shiftKey === wantShift &&
          event.metaKey === wantMeta
        ) {
          event.preventDefault()
          onTrigger(overlay.id)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, onTrigger, overlays])
}

/**
 * Global "入乡随俗" space immersion layer, mounted persistently at the space layout level
 * (`/c/[slug]/layout.tsx` and `/h/[slug]/layout.tsx`) so EVERY subpage (settings, blog,
 * Q&A, chat, programs, plugins) inherits the space's skin, backdrop and overlays seamlessly.
 *
 * When `PortalLayoutStudio` mounts a nested `<SpacePluginLayers isLiveOverride />`, the
 * outer layout layer automatically yields until the studio unmounts.
 */
export function SpacePluginLayers({
  spaceId,
  spaceKind,
  backdrop,
  overlays = [],
  skin,
  runtimes,
  safeMode = false,
  isLiveOverride = false,
  previewUserTheme = null,
  children,
}: {
  spaceId: string
  spaceKind: SpaceKind
  backdrop?: SpaceBackdropConfig | null
  overlays?: SpaceOverlayConfig[]
  skin?: SpaceSkinConfig | null
  runtimes: Record<string, SerializedPluginRuntime>
  safeMode?: boolean
  /** True inside PortalLayoutStudio so live edits cleanly override the parent layout layer. */
  isLiveOverride?: boolean
  /** Optional simulated visitor theme while editing the light/dark skin sections in Studio. */
  previewUserTheme?: 'light' | 'dark' | null
  children: React.ReactNode
}) {
  const layerOwnerId = useId()
  const parentOverride = useContext(SpaceLayerOverrideContext)
  const [childOverrideCount, setChildOverrideCount] = useState(0)
  const [urlSafe, setUrlSafe] = useState(safeMode)
  const [cleanView, setCleanView] = useState(false)
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)
  // Start as null and read synchronously in layoutEffect so dark-mode visitors NEVER flash light first.
  const [userTheme, setUserTheme] = useState<'light' | 'dark' | null>(null)
  const [openOverlays, setOpenOverlays] = useState<Set<string>>(() => {
    return new Set(overlays.filter((o) => o.enabled && o.trigger === 'always').map((o) => o.id))
  })

  // If this is a nested live studio preview, tell the outer space layout to yield.
  useIsomorphicLayoutEffect(() => {
    if (!isLiveOverride || !parentOverride) return
    return parentOverride.acquire()
  }, [isLiveOverride, parentOverride])

  const overrideApi = useMemo(
    () => ({
      acquire: () => {
        setChildOverrideCount((c) => c + 1)
        return () => setChildOverrideCount((c) => Math.max(0, c - 1))
      },
    }),
    [],
  )

  const yielded = !isLiveOverride && childOverrideCount > 0

  useIsomorphicLayoutEffect(() => {
    setCleanView(readCleanSpaces().has(spaceId))
    setUrlSafe(safeMode || new URLSearchParams(window.location.search).get('safe') === '1')
  }, [safeMode, spaceId])

  useIsomorphicLayoutEffect(() => {
    const appEl = document.querySelector('.hc-app') as HTMLElement | null
    setPortalTarget(appEl ?? document.body)
    if (!appEl) return
    const syncUserTheme = () => {
      const attr = appEl.getAttribute('data-theme')
      setUserTheme(attr === 'dark' ? 'dark' : 'light')
    }
    syncUserTheme()
    const observer = new MutationObserver(syncUserTheme)
    observer.observe(appEl, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  const safeParam = urlSafe
  const bypassed = safeParam || cleanView || yielded
  const themeReady = userTheme !== null

  const toggleCleanView = () => {
    setCleanView((prev) => {
      const next = !prev
      const set = readCleanSpaces()
      if (next) set.add(spaceId)
      else set.delete(spaceId)
      writeCleanSpaces(set)
      return next
    })
  }

  const toggleOverlay = useMemo(
    () => (id: string) => {
      setOpenOverlays((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
    },
    [],
  )

  useOverlayHotkeys(overlays, toggleOverlay, bypassed)

  const effectiveUserTheme = previewUserTheme ?? userTheme
  const rawBackdrop = !bypassed && backdrop?.enabled ? runtimes[backdrop.pluginId] : null
  const backdropTargetTone: 'light' | 'dark' | null = !effectiveUserTheme
    ? null
    : skin?.tone === 'dark' || skin?.tone === 'light'
      ? skin.tone
      : effectiveUserTheme === 'dark'
        ? 'dark'
        : inferGradientTone(skin?.bgGradient) === 'dark'
          ? 'dark'
          : 'light'
  const backdropMode = backdrop?.themeMode ?? 'all'
  const activeBackdrop =
    rawBackdrop &&
    backdropTargetTone &&
    (backdropMode === 'all' || backdropMode === backdropTargetTone)
      ? rawBackdrop
      : null
  const activeOverlays = bypassed
    ? []
    : overlays.filter((o) => o.enabled && Boolean(runtimes[o.pluginId]))
  const visual =
    bypassed || !effectiveUserTheme
      ? { tone: null, baseBgColor: null, bgGradient: null, bgImage: null, dimForDark: false }
      : resolveSpaceVisual({
          skin,
          hasBackdrop: Boolean(activeBackdrop),
          spaceKind,
          userTheme: effectiveUserTheme,
        })
  const hasSkinVisual = Boolean(visual.bgImage || visual.bgGradient)
  const isImmersed = Boolean(effectiveUserTheme && !bypassed && (activeBackdrop || hasSkinVisual || visual.baseBgColor))
  const effectiveTone = visual.tone

  const hasAnyCustomLayer = Boolean(
    !yielded &&
      ((backdrop?.enabled && runtimes[backdrop.pluginId]) ||
        overlays.some((o) => o.enabled && runtimes[o.pluginId]) ||
        (skin &&
          (skin.bgImage ||
            skin.bgGradient ||
            skin.bgImageDark ||
            skin.bgGradientDark ||
            skin.blurPx ||
            skin.surfaceOpacity ||
            skin.fontFamily ||
            skin.radius ||
            skin.tone))),
  )

  // Synchronize global shell immersion attributes & skin CSS variables onto `.hc-app` before paint.
  useIsomorphicLayoutEffect(() => {
    if (yielded || !themeReady) return
    const appEl = document.querySelector('.hc-app') as HTMLElement | null
    if (!appEl) return

    const prevRadius = appEl.style.getPropertyValue('--hc-radius')
    const prevFont = appEl.style.fontFamily

    appEl.setAttribute('data-space-layer-owner', layerOwnerId)

    if (previewUserTheme) appEl.setAttribute('data-space-previewing', 'true')
    else appEl.removeAttribute('data-space-previewing')

    if (isImmersed) appEl.setAttribute('data-space-immersed', 'true')
    else appEl.removeAttribute('data-space-immersed')

    if (effectiveTone) appEl.setAttribute('data-space-tone', effectiveTone)
    else appEl.removeAttribute('data-space-tone')

    if (!bypassed && skin) {
      if (typeof skin.radius === 'number') {
        appEl.style.setProperty('--hc-radius', `${skin.radius}px`)
      }
      if (typeof skin.blurPx === 'number' && skin.blurPx > 0) {
        appEl.style.setProperty('--hc-skin-blur', `${skin.blurPx}px`)
        appEl.setAttribute('data-space-glass', 'true')
      } else {
        appEl.style.removeProperty('--hc-skin-blur')
        appEl.removeAttribute('data-space-glass')
      }
      if (typeof skin.surfaceOpacity === 'number' && skin.surfaceOpacity < 1) {
        appEl.style.setProperty('--hc-skin-surface-pct', `${Math.round(skin.surfaceOpacity * 100)}%`)
      } else if (isImmersed) {
        appEl.style.setProperty('--hc-skin-surface-pct', '82%')
      } else {
        appEl.style.removeProperty('--hc-skin-surface-pct')
      }
      if (skin.fontFamily) appEl.style.fontFamily = skin.fontFamily
    } else {
      appEl.style.removeProperty('--hc-skin-blur')
      appEl.removeAttribute('data-space-glass')
      if (isImmersed) appEl.style.setProperty('--hc-skin-surface-pct', '82%')
      else appEl.style.removeProperty('--hc-skin-surface-pct')
    }

    return () => {
      // Only clear shell attributes if we are still the active owner; prevents a yielding
      // outer layout (e.g. ExploreSpaceLayout) from wiping attributes just set by a nested
      // Studio override (PortalLayoutStudio).
      if (appEl.getAttribute('data-space-layer-owner') !== layerOwnerId) return
      appEl.removeAttribute('data-space-layer-owner')
      appEl.removeAttribute('data-space-previewing')
      appEl.removeAttribute('data-space-immersed')
      appEl.removeAttribute('data-space-tone')
      appEl.removeAttribute('data-space-glass')
      appEl.style.removeProperty('--hc-skin-blur')
      appEl.style.removeProperty('--hc-skin-surface-pct')
      if (prevRadius) appEl.style.setProperty('--hc-radius', prevRadius)
      else appEl.style.removeProperty('--hc-radius')
      appEl.style.fontFamily = prevFont
    }
  }, [bypassed, effectiveTone, isImmersed, layerOwnerId, previewUserTheme, skin, themeReady, yielded])

  const globalSkinStyle = useMemo(() => {
    if (!isImmersed) return undefined
    const style: React.CSSProperties = {}
    if (visual.baseBgColor) style.backgroundColor = visual.baseBgColor
    if (visual.bgImage) {
      style.backgroundImage = `url("${visual.bgImage.replace(/"/g, '')}")`
      style.backgroundSize = 'cover'
      style.backgroundPosition = 'center'
    } else if (visual.bgGradient) {
      style.backgroundImage = visual.bgGradient
    }
    return style
  }, [isImmersed, visual.baseBgColor, visual.bgGradient, visual.bgImage])

  const globalLayers =
    !yielded && portalTarget && (isImmersed || activeBackdrop)
      ? createPortal(
          <>
            {isImmersed ? (
              <div
                className={`hc-global-skin${visual.dimForDark ? ' hc-global-skin-dimmed' : ''}`}
                style={globalSkinStyle}
                aria-hidden="true"
              />
            ) : null}
            {activeBackdrop ? (
              <div
                className={`hc-global-backdrop${backdrop?.interactive ? ' hc-global-backdrop-interactive' : ''}`}
                aria-hidden={!backdrop?.interactive}
              >
                <CommunityPluginFrame
                  html={activeBackdrop.code}
                  title={activeBackdrop.name}
                  spaceId={spaceId}
                  spaceKind={spaceKind}
                  pluginId={activeBackdrop.pluginId}
                  mode="backdrop"
                  libSources={activeBackdrop.libSources}
                  embedDomains={activeBackdrop.embedDomains}
                  instanceConfig={backdrop?.config}
                  hostTheme={effectiveTone ?? effectiveUserTheme ?? undefined}
                />
              </div>
            ) : null}
          </>,
          portalTarget,
        )
      : null

  return (
    <SpaceLayerOverrideContext.Provider value={overrideApi}>
      <div className="hc-space-stage">
        {globalLayers}

        {safeParam && !yielded ? (
          <div className="hc-safe-banner" role="status">
            <span>安全模式已启用：已跳过自定义背景、浮层与主题皮肤。</span>
          </div>
        ) : null}

        <div className="hc-space-foreground">{children}</div>

        {hasAnyCustomLayer && !safeParam ? (
          <div className="hc-space-layer-dock">
            {activeOverlays
              .filter((o) => o.trigger !== 'always')
              .map((overlay) => {
                const rt = runtimes[overlay.pluginId]
                const isOpen = openOverlays.has(overlay.id)
                return (
                  <button
                    key={overlay.id}
                    type="button"
                    className={`hc-layer-pill${isOpen ? ' hc-layer-pill-active' : ''}`}
                    onClick={() => toggleOverlay(overlay.id)}
                    title={
                      overlay.trigger === 'hotkey' && overlay.hotkey
                        ? `快捷键：${overlay.hotkey}`
                        : undefined
                    }
                  >
                    {overlay.label || rt.name}
                  </button>
                )
              })}
            <button
              type="button"
              className="hc-layer-pill hc-layer-pill-safe"
              onClick={toggleCleanView}
              title="切换是否加载此空间的自定义背景、皮肤与彩蛋"
            >
              {cleanView ? '恢复装扮' : '纯净视图'}
            </button>
          </div>
        ) : null}

        {activeOverlays
          .filter((o) => openOverlays.has(o.id))
          .map((overlay) => {
            const rt = runtimes[overlay.pluginId]
            return (
              <div
                key={overlay.id}
                className="hc-space-overlay-modal"
                role="dialog"
                aria-label={rt.name}
              >
                <div className="hc-space-overlay-head">
                  <strong>{overlay.label || rt.name}</strong>
                  <button
                    type="button"
                    className="hc-text-button"
                    onClick={() => toggleOverlay(overlay.id)}
                  >
                    关闭 ✕
                  </button>
                </div>
                <CommunityPluginFrame
                  className="hc-space-overlay-frame"
                  html={rt.code}
                  title={rt.name}
                  spaceId={spaceId}
                  spaceKind={spaceKind}
                  pluginId={rt.pluginId}
                  mode="overlay"
                  libSources={rt.libSources}
                  embedDomains={rt.embedDomains}
                  instanceConfig={overlay.config}
                  hostTheme={effectiveTone ?? effectiveUserTheme ?? undefined}
                  onClose={() => toggleOverlay(overlay.id)}
                />
              </div>
            )
          })}
      </div>
    </SpaceLayerOverrideContext.Provider>
  )
}

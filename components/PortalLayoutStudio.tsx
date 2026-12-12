'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { isCommunityPluginId } from '@/lib/plugin-catalog'
import { defaultConfigFromSchema } from '@/lib/community-plugin-shared'
import { isAudioMediaUrl, isCommunityMediaUrl } from '@/lib/media-url'
import { applyStudioModuleAction } from '@/lib/portal-studio-modules'
import {
  makeModule,
  moduleModesFor,
} from '@/lib/portal-modules'
import type {
  PluginManifest,
  PortalConfig,
  PortalContentAlign,
  PortalLayouts,
  PortalModule,
  PortalModuleMode,
  PortalPreset,
  PortalPublication,
  Space,
  SpaceBackdropConfig,
  SpaceKind,
  SpaceOverlayConfig,
  SpaceSkinConfig,
  User,
} from '@/lib/types'
import type { PortalStream } from '@/lib/portal'
import type { SpaceAgentLayoutProposal } from '@/lib/ai-space-agent'
import type { ResolvedPortalModule } from '@/lib/portal-config'
import { PortalModuleView } from './PortalModules'
import { PortalLayoutControls } from './PortalLayoutControls'
import { PortalModuleFields } from './PortalModuleFields'
import { PortalModuleSettingsDialog } from './PortalModuleSettingsDialog'
import { SpaceLayerEditor } from './SpaceLayerEditor'
import { SpacePluginLayers, type SerializedPluginRuntime } from './SpacePluginLayers'
import { ExpertPluginEditor } from './ExpertPluginEditor'
import { SpaceAiBar, type SpaceAiAppliedPayload } from './SpaceAiBar'

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function cloneModule(module: PortalModule): PortalModule {
  return {
    ...module,
    id: newId(),
    config: JSON.parse(JSON.stringify(module.config ?? {})) as Record<string, unknown>,
  }
}

function moveTo(modules: PortalModule[], from: number, to: number): PortalModule[] {
  if (from === to || from < 0 || to < 0 || from >= modules.length || to >= modules.length) {
    return modules
  }
  const next = [...modules]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/**
 * The layout editor IS the rendered page: modules are drawn with the real components,
 * and each block carries its own drag handle / settings / duplicate / delete. Adding a
 * module also installs and enables its plugin on demand — there is no separate plugin
 * manager. Changes update the canvas immediately and auto-save in the background.
 */
export function PortalLayoutStudio({
  apiBase,
  kind,
  space,
  basePath,
  memberCount = 0,
  owner,
  blogEnabled,
  initialModules,
  initialPreset,
  initialPortal,
  catalog,
  installedIds,
  enabledIds,
  streams,
  initialBackdrop = null,
  initialOverlays = [],
  initialSkin = null,
  initialContentAlign,
  customPlugins = [],
  pluginRuntimes = {},
  siteAiDefault = { configured: false },
}: {
  /** `/api/communities/<id>`, `/api/homes/<id>` or `/api/explore`. */
  apiBase: string
  kind: SpaceKind
  space: Space
  basePath: string
  memberCount?: number
  owner?: User | null
  blogEnabled: boolean
  initialModules: PortalModule[]
  initialPreset?: PortalPreset
  initialPortal?: PortalConfig
  /** Every module-capable plugin, installed or not; adding one installs it. */
  catalog: PluginManifest[]
  installedIds: string[]
  enabledIds: string[]
  /** Server slices for the saved list; new modules show an empty block until refresh. */
  streams: PortalStream[]
  initialBackdrop?: SpaceBackdropConfig | null
  initialOverlays?: SpaceOverlayConfig[]
  initialSkin?: SpaceSkinConfig | null
  initialContentAlign?: PortalContentAlign
  customPlugins?: PluginManifest[]
  pluginRuntimes?: Record<string, SerializedPluginRuntime>
  siteAiDefault?: { configured: boolean; providerId?: string; model?: string }
}) {
  const resolvedInitialAlign: PortalContentAlign =
    initialContentAlign ?? (initialPortal?.contentAlign === 'center' ? 'center' : 'top')
  const [modules, setModules] = useState<PortalModule[]>(initialModules)
  const [preset, setPreset] = useState<PortalPreset | undefined>(initialPreset)
  const [backdrop, setBackdrop] = useState<SpaceBackdropConfig | null>(initialBackdrop)
  const [overlays, setOverlays] = useState<SpaceOverlayConfig[]>(initialOverlays)
  const [skin, setSkin] = useState<SpaceSkinConfig | null>(initialSkin)
  const [contentAlign, setContentAlign] = useState<PortalContentAlign>(resolvedInitialAlign)
  const [liveCatalog, setLiveCatalog] = useState<PluginManifest[]>(catalog)
  const [liveCustomPlugins, setLiveCustomPlugins] = useState<PluginManifest[]>(customPlugins)
  const [liveRuntimes, setLiveRuntimes] = useState<Record<string, SerializedPluginRuntime>>(pluginRuntimes)
  const [expertMode, setExpertMode] = useState(false)
  const [previewSkinTheme, setPreviewSkinTheme] = useState<'light' | 'dark' | null>(null)
  const [focusedPluginId, setFocusedPluginId] = useState<string | undefined>(undefined)
  const [undoStack, setUndoStack] = useState<
    Array<{
      modules: PortalModule[]
      preset?: PortalPreset
      backdrop: SpaceBackdropConfig | null
      overlays: SpaceOverlayConfig[]
      skin: SpaceSkinConfig | null
      contentAlign: PortalContentAlign
    }>
  >([])
  const backdropRef = useRef<SpaceBackdropConfig | null>(initialBackdrop)
  const overlaysRef = useRef<SpaceOverlayConfig[]>(initialOverlays)
  const skinRef = useRef<SpaceSkinConfig | null>(initialSkin)
  const contentAlignRef = useRef<PortalContentAlign>(resolvedInitialAlign)
  const [installed, setInstalled] = useState<Set<string>>(new Set(installedIds))
  const [enabled, setEnabled] = useState<Set<string>>(new Set(enabledIds))
  const [editingId, setEditingId] = useState<string | null>(null)
  const [moduleDialog, setModuleDialog] = useState<{ expected: PortalConfig; module: PortalModule; draft: PortalModule } | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const paletteRef = useRef<HTMLElement | null>(null)
  const [palettePos, setPalettePos] = useState<{ x: number; y: number } | null>(null)
  const paletteDrag = useRef<{ dx: number; dy: number; pointerId: number } | null>(null)
  const [busyAdd, setBusyAdd] = useState<string | null>(null)
  const [uploadingId, setUploadingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragPlugin, setDragPlugin] = useState<AddOption | null>(null)
  const dragPluginRef = useRef<AddOption | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const saveTimer = useRef<number | null>(null)
  const savingRef = useRef(false)
  const pending = useRef<{
    modules: PortalModule[]
    preset?: PortalPreset
    backdrop: SpaceBackdropConfig | null
    overlays: SpaceOverlayConfig[]
    skin: SpaceSkinConfig | null
    contentAlign: PortalContentAlign
  } | null>(null)
  // Settings fields can fire several changes before React re-renders; always read the
  // latest list from a ref so one field cannot overwrite another with a stale closure.
  const modulesRef = useRef<PortalModule[]>(initialModules)

  const PALETTE_POS_KEY = 'hicomu-studio-palette-pos'

  /** Keep the floating palette inside the viewport after a drag/resize. */
  function clampPalette(x: number, y: number): { x: number; y: number } {
    const panel = paletteRef.current
    const width = panel?.offsetWidth ?? 126
    const height = panel?.offsetHeight ?? 320
    return {
      x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - width - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - height - 8)),
    }
  }

  function startPaletteDrag(event: React.PointerEvent<HTMLElement>) {
    if (event.button !== 0 || !paletteRef.current) return
    const rect = paletteRef.current.getBoundingClientRect()
    paletteDrag.current = {
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
      pointerId: event.pointerId,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  function movePaletteDrag(event: React.PointerEvent<HTMLElement>) {
    const drag = paletteDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setPalettePos(clampPalette(event.clientX - drag.dx, event.clientY - drag.dy))
  }

  function endPaletteDrag(event: React.PointerEvent<HTMLElement>) {
    const drag = paletteDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    paletteDrag.current = null
    setPalettePos((current) => {
      if (current) {
        try {
          localStorage.setItem(PALETTE_POS_KEY, JSON.stringify(current))
        } catch {
          // Private mode: the position simply won't persist.
        }
      }
      return current
    })
  }

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PALETTE_POS_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown }
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          requestAnimationFrame(() => setPalettePos(clampPalette(parsed.x as number, parsed.y as number)))
        }
      }
    } catch {
      // Ignore malformed/private storage.
    }
    const onResize = () => setPalettePos((current) => (current ? clampPalette(current.x, current.y) : current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const presetRef = useRef<PortalPreset | undefined>(initialPreset)
  const savedPortal = useRef(initialPortal)
  const [studioPortal, setStudioPortal] = useState(initialPortal)
  const [layoutSaving, setLayoutSaving] = useState(false)
  const layoutSavingRef = useRef(false)
  const [layoutUndo, setLayoutUndo] = useState<Array<PortalLayouts | null>>([])
  const [layoutProposal, setLayoutProposal] = useState<SpaceAgentLayoutProposal | null>(null)
  const placeInGridRef = useRef<((id: string) => void) | null>(null)
  const router = useRouter()

  useEffect(() => {
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
    }
  }, [])

  const catalogById = new Map(liveCatalog.map((plugin) => [plugin.id, plugin]))
  type AddOption = { key: string; pluginId: string; mode: PortalModuleMode; label: string }
  // One tile per plugin (label is just the plugin name). The block's own 设置 switches a
  // stream plugin between entry/stream; two tiles for the same plugin only added noise.
  // Music and the site-wide explore feed are one-per-space: hide the tile once present.
  const hasMusic = modules.some((module) => module.pluginId === 'music')
  const hasExplore = modules.some((module) => module.pluginId === 'explore')
  const addOptions: AddOption[] = liveCatalog
    .filter(
      (plugin) =>
        (plugin.id !== 'music' || !hasMusic) &&
        (plugin.id !== 'explore' || !hasExplore) &&
        (!isCommunityPluginId(plugin.id) || installed.has(plugin.id)),
    )
    .map((plugin) => ({
      key: `${plugin.id}:${moduleModesFor(plugin.id)[0]}`,
      pluginId: plugin.id,
      mode: moduleModesFor(plugin.id)[0],
      label: plugin.name,
    }))

  async function flush() {
    if (savingRef.current || layoutSavingRef.current) return
    const task = pending.current
    if (!task) {
      setSaving(false)
      return
    }
    pending.current = null
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const res = await fetch(`${apiBase}/portal`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          portal: {
            ...(task.preset ? { preset: task.preset } : {}),
            modules: task.modules.map((module) => ({
              id: module.id,
              pluginId: module.pluginId,
              mode: module.mode,
              ...(module.title ? { title: module.title } : {}),
              limit: module.limit,
              config: module.config,
            })),
            ...(task.backdrop !== null ? { backdrop: task.backdrop } : { backdrop: null }),
            ...(task.overlays.length > 0 ? { overlays: task.overlays } : { overlays: [] }),
            ...(task.skin !== null ? { skin: task.skin } : { skin: null }),
            ...(task.contentAlign === 'center' ? { contentAlign: 'center' } : {}),
          },
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: unknown } | null
        setError(
          typeof data?.message === 'string' && data.message
            ? data.message
            : '保存失败，请稍后再试',
        )
        return
      }
      const result = (await res.json()) as { portal: PortalConfig }
      savedPortal.current = result.portal
      setStudioPortal(result.portal)
      setMessage('已自动保存')
      // Refresh stream slices and the saved module props; local order stays put.
      router.refresh()
    } catch {
      setError('网络异常，请稍后再试')
    } finally {
      savingRef.current = false
      if (pending.current) void flush()
      else setSaving(false)
    }
  }

  async function saveLayouts(layouts: PortalLayouts | null, undo = false, base?: PortalConfig): Promise<boolean> {
    if (savingRef.current || layoutSavingRef.current || pending.current || !savedPortal.current) return false
    const expected = base ?? savedPortal.current
    layoutSavingRef.current = true
    setLayoutSaving(true)
    setError('')
    try {
      const res = await fetch(`${apiBase}/portal`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ layoutEdit: { expected, layouts } }),
      })
      const result = (await res.json()) as { portal?: PortalConfig; message?: string }
      if (!res.ok || !result.portal) {
        setError(result.message ?? '保存布局失败，请稍后再试')
        return false
      }
      savedPortal.current = result.portal
      setStudioPortal(result.portal)
      setLayoutUndo((history) => undo ? history.slice(0, -1) : [...history.slice(-14), expected.layouts ?? null])
      setMessage(undo ? '已撤销布局变更' : '已自动保存布局')
      router.refresh()
      return true
    } catch {
      setError('网络异常，布局草稿未保存')
      return false
    } finally {
      layoutSavingRef.current = false
      setLayoutSaving(false)
      if (pending.current) void flush()
    }
  }

  async function savePublication(target: PortalPublication): Promise<boolean> {
    const expected = savedPortal.current
    if (!expected || savingRef.current || layoutSavingRef.current || pending.current) return false
    layoutSavingRef.current = true
    setLayoutSaving(true)
    setError('')
    try {
      const res = await fetch(`${apiBase}/portal`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ publishLayout: { expected, target } }),
      })
      const result = (await res.json()) as { portal?: PortalConfig; message?: string }
      if (!res.ok || !result.portal) throw new Error(result.message ?? '切换首页排布失败')
      savedPortal.current = result.portal
      setStudioPortal(result.portal)
      setMessage(target === 'legacy' ? '已恢复旧排布' : '已发布双端布局')
      router.refresh()
      return true
    } catch (error) {
      setError(error instanceof Error ? error.message : '网络异常，请稍后再试')
      return false
    } finally {
      layoutSavingRef.current = false
      setLayoutSaving(false)
      if (pending.current) void flush()
    }
  }

  function scheduleSave(
    nextModules: PortalModule[],
    nextPreset = presetRef.current,
    delay = 450,
  ) {
    pending.current = {
      modules: nextModules,
      preset: nextPreset,
      backdrop: backdropRef.current,
      overlays: overlaysRef.current,
      skin: skinRef.current,
      contentAlign: contentAlignRef.current,
    }
    setSaving(true)
    setMessage('')
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void flush(), delay)
  }

  function updateBackdrop(next: SpaceBackdropConfig | null) {
    backdropRef.current = next
    setBackdrop(next)
    scheduleSave(modulesRef.current, presetRef.current, 300)
  }

  function updateOverlays(next: SpaceOverlayConfig[]) {
    overlaysRef.current = next
    setOverlays(next)
    scheduleSave(modulesRef.current, presetRef.current, 300)
  }

  function updateSkin(next: SpaceSkinConfig | null) {
    skinRef.current = next
    setSkin(next)
    scheduleSave(modulesRef.current, presetRef.current, 350)
  }

  function updateContentAlign(next: PortalContentAlign) {
    if (contentAlignRef.current === next) return
    contentAlignRef.current = next
    setContentAlign(next)
    scheduleSave(modulesRef.current, presetRef.current, 200)
  }

  function pushUndoSnapshot() {
    setUndoStack((prev) => [
      ...prev.slice(-14),
      {
        modules: JSON.parse(JSON.stringify(modulesRef.current)) as PortalModule[],
        preset: presetRef.current,
        backdrop: backdropRef.current ? JSON.parse(JSON.stringify(backdropRef.current)) : null,
        overlays: JSON.parse(JSON.stringify(overlaysRef.current)) as SpaceOverlayConfig[],
        skin: skinRef.current ? JSON.parse(JSON.stringify(skinRef.current)) : null,
        contentAlign: contentAlignRef.current,
      },
    ])
  }

  function handleUndo() {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev
      const snap = prev[prev.length - 1]
      modulesRef.current = snap.modules
      presetRef.current = snap.preset
      backdropRef.current = snap.backdrop
      overlaysRef.current = snap.overlays
      skinRef.current = snap.skin
      contentAlignRef.current = snap.contentAlign
      setModules(snap.modules)
      setPreset(snap.preset)
      setBackdrop(snap.backdrop)
      setOverlays(snap.overlays)
      setSkin(snap.skin)
      setContentAlign(snap.contentAlign)
      scheduleSave(snap.modules, snap.preset, 100)
      return prev.slice(0, -1)
    })
  }

  function handleAiApplied(payload: SpaceAiAppliedPayload) {
    pushUndoSnapshot()

    if (Object.keys(payload.runtimes).length > 0) {
      setLiveRuntimes((prev) => ({ ...prev, ...payload.runtimes }))
    }

    if (payload.touchedPluginIds.length > 0) {
      setInstalled((prev) => new Set([...prev, ...payload.touchedPluginIds]))
      setEnabled((prev) => new Set([...prev, ...payload.touchedPluginIds]))
    }

    if (payload.plugins.length > 0) {
      const incomingManifests: PluginManifest[] = payload.plugins.map((p) => ({
        id: p.id,
        name: p.name,
        version: '0.1.0',
        author: '',
        kind: 'community',
        icon: p.icon,
        description: p.description,
        surfaces: p.surfaces as PluginManifest['surfaces'],
        permissions: p.permissions as PluginManifest['permissions'],
        storage: { scope: 'community', quotaBytes: 5 * 1024 * 1024 },
        configSchema: p.configSchema,
        visibility: { default: 'members', max: 'members' },
        supportsAnonymous: false,
        core: false,
        libs: p.libs as PluginManifest['libs'],
        embedDomains: p.embedDomains,
      }))
      setLiveCustomPlugins((prev) => {
        const map = new Map(prev.map((x) => [x.id, x] as const))
        for (const m of incomingManifests) map.set(m.id, m)
        return [...map.values()]
      })
      setLiveCatalog((prev) => {
        const map = new Map(prev.map((x) => [x.id, x] as const))
        for (const m of incomingManifests) {
          if (m.surfaces.some((s) => s.type === 'home-module' || s.type === 'home-widget')) {
            map.set(m.id, m)
          }
        }
        return [...map.values()]
      })
      setInstalled((prev) => new Set([...prev, ...payload.touchedPluginIds]))
      setEnabled((prev) => new Set([...prev, ...payload.touchedPluginIds]))
    }

    if (payload.touchedPluginIds.length > 0) {
      setFocusedPluginId(payload.touchedPluginIds[payload.touchedPluginIds.length - 1])
    }

    const nextPortal = payload.portal
    savedPortal.current = nextPortal
    setStudioPortal(nextPortal)
    modulesRef.current = nextPortal.modules
    presetRef.current = nextPortal.preset
    backdropRef.current = nextPortal.backdrop ?? null
    overlaysRef.current = nextPortal.overlays ?? []
    skinRef.current = nextPortal.skin ?? null
    const nextAlign: PortalContentAlign = nextPortal.contentAlign === 'center' ? 'center' : 'top'
    contentAlignRef.current = nextAlign
    setModules(nextPortal.modules)
    setPreset(nextPortal.preset)
    setBackdrop(nextPortal.backdrop ?? null)
    setOverlays(nextPortal.overlays ?? [])
    setSkin(nextPortal.skin ?? null)
    setContentAlign(nextAlign)
    setMessage('已实时应用')
  }

  function handleExpertLivePreview(patch: {
    pluginId: string
    code: string
    embedDomains: string[]
    configSchema: Record<string, unknown>
  }) {
    setLiveRuntimes((prev) => {
      const existing = prev[patch.pluginId]
      const pluginMeta =
        liveCustomPlugins.find((p) => p.id === patch.pluginId) ??
        liveCatalog.find((p) => p.id === patch.pluginId)
      return {
        ...prev,
        [patch.pluginId]: {
          pluginId: patch.pluginId,
          name: existing?.name ?? pluginMeta?.name ?? patch.pluginId,
          code: patch.code,
          libSources: existing?.libSources ?? [],
          embedDomains: patch.embedDomains,
        },
      }
    })
    setLiveCatalog((prev) =>
      prev.map((p) =>
        p.id === patch.pluginId
          ? { ...p, configSchema: patch.configSchema, embedDomains: patch.embedDomains }
          : p,
      ),
    )
    setLiveCustomPlugins((prev) =>
      prev.map((p) =>
        p.id === patch.pluginId
          ? { ...p, configSchema: patch.configSchema, embedDomains: patch.embedDomains }
          : p,
      ),
    )
  }

  function handleExpertSaved(saved: {
    pluginId: string
    version: string
    code: string
    manifest: PluginManifest
  }) {
    handleExpertLivePreview({
      pluginId: saved.pluginId,
      code: saved.code,
      embedDomains: saved.manifest.embedDomains ?? [],
      configSchema: saved.manifest.configSchema,
    })
    setMessage(`代码已保存 (v${saved.version})`)
    router.refresh()
  }

  function renderExpertEditor(pluginId: string) {
    const plugin =
      liveCustomPlugins.find((p) => p.id === pluginId) ?? liveCatalog.find((p) => p.id === pluginId)
    const rt = liveRuntimes[pluginId]
    if (!plugin || !rt) return null
    return (
      <ExpertPluginEditor
        spaceId={space.id}
        plugin={plugin}
        initialCode={rt.code}
        onLivePreviewChange={handleExpertLivePreview}
        onSaved={handleExpertSaved}
      />
    )
  }

  function commit(nextModules: PortalModule[], nextPreset = presetRef.current, delay = 450) {
    modulesRef.current = nextModules
    presetRef.current = nextPreset
    setModules(nextModules)
    setPreset(nextPreset)
    scheduleSave(nextModules, nextPreset, delay)
  }

  function update(index: number, patch: (module: PortalModule) => PortalModule) {
    commit(modulesRef.current.map((module, i) => (i === index ? patch(module) : module)))
  }

  async function uploadPortalMedia(kind: 'image' | 'audio', file: File): Promise<string> {
    const fallback = kind === 'image' ? '图片上传失败' : '音乐上传失败'
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`${apiBase}/media`, { method: 'POST', body: form })
    const data = (await res.json().catch(() => ({}))) as { message?: string; url?: unknown }
    if (!res.ok) throw new Error(data.message || fallback)
    const src = data.url
    if (typeof src !== 'string' || !(kind === 'image' ? isCommunityMediaUrl(src, space.id) : isAudioMediaUrl(src, space.id))) {
      throw new Error(fallback)
    }
    return src
  }

  async function uploadInline(moduleId: string, kind: 'image' | 'audio', file: File | undefined) {
    if (!file || uploadingId) return
    setUploadingId(moduleId)
    setError('')
    try {
      const src = await uploadPortalMedia(kind, file)
      commit(modulesRef.current.map((module) => module.id === moduleId
        ? { ...module, config: { ...module.config, src } }
        : module))
    } catch (error) {
      setError(error instanceof Error ? error.message : '上传失败')
    } finally {
      setUploadingId(null)
    }
  }

  function openModuleSettings(id: string) {
    const expected = savedPortal.current
    if (!expected || savingRef.current || pending.current || layoutSavingRef.current) return
    const module = expected.modules.find((item) => item.id === id)
    if (!module) return
    setModuleDialog({ expected, module, draft: module })
    if (isCommunityPluginId(module.pluginId)) setFocusedPluginId(module.pluginId)
  }

  async function saveModuleSettings(expected: PortalConfig, module: PortalModule) {
    if (savingRef.current || pending.current || layoutSavingRef.current) throw new Error('工作室正在保存，请稍后再试')
    layoutSavingRef.current = true
    setLayoutSaving(true)
    try {
      const res = await fetch(`${apiBase}/portal`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ editModule: { expected, module } }),
      })
      const result = (await res.json()) as { portal?: PortalConfig; message?: string }
      if (!res.ok || !result.portal) throw new Error(result.message ?? '保存设置失败')
      const portal = result.portal
      savedPortal.current = portal
      setStudioPortal(portal)
      const committed = portal.modules.find((item) => item.id === module.id)
      if (committed) {
        const next = modulesRef.current.map((item) => item.id === committed.id ? committed : item)
        modulesRef.current = next
        setModules(next)
      }
      setModuleDialog(null)
      setMessage('已保存模块设置')
      router.refresh()
    } finally {
      layoutSavingRef.current = false
      setLayoutSaving(false)
      if (pending.current) void flush()
    }
  }

  function duplicate(index: number): string | null {
    const current = modulesRef.current
    const source = current[index]
    if (!source || source.pluginId === 'music' || source.pluginId === 'explore') return null
    const copy = cloneModule(source)
    const next = [...current]
    next.splice(index + 1, 0, copy)
    commit(next, presetRef.current, 100)
    return copy.id
  }

  function removeFromStudio(id: string) {
    const current = { ...savedPortal.current, modules: modulesRef.current }
    const next = applyStudioModuleAction(current, { type: 'remove', id })
    commit(next.modules, presetRef.current, 100)
  }

  function remove(index: number) {
    commit(
      modulesRef.current.filter((_, i) => i !== index),
      presetRef.current,
      100,
    )
  }

  function onDrop(index: number) {
    if (dragIndex === null) return
    const current = modulesRef.current
    const next = moveTo(current, dragIndex, index)
    setDragIndex(null)
    setDragOverIndex(null)
    if (next !== current) commit(next, presetRef.current, 100)
  }

  /** Drop a plugin tile onto the canvas: insert at the drop position, not always last. */
  async function addAt(option: AddOption, index: number) {
    if (busyAdd) return
    if (
      option.pluginId === 'music' &&
      modulesRef.current.some((module) => module.pluginId === 'music')
    ) {
      setError('每个空间只能有一个音乐模块')
      return
    }
    if (
      option.pluginId === 'explore' &&
      modulesRef.current.some((module) => module.pluginId === 'explore')
    ) {
      setError('每个空间只能有一个公开内容模块')
      return
    }
    setBusyAdd(option.key)
    setError('')
    try {
      if (!(await ensurePlugin(option.pluginId))) return
      const current = modulesRef.current
      const at = Math.max(0, Math.min(index, current.length))
      const next = [...current]
      const addedPlugin = catalogById.get(option.pluginId)
      const initialConfig =
        addedPlugin && isCommunityPluginId(option.pluginId)
          ? defaultConfigFromSchema(addedPlugin.configSchema)
          : undefined
      next.splice(
        at,
        0,
        makeModule({
          id: newId(),
          pluginId: option.pluginId,
          mode: option.mode,
          ...(option.pluginId === 'explore' ? { limit: 20 } : {}),
          ...(initialConfig ? { config: initialConfig } : {}),
        }),
      )
      commit(next, presetRef.current, 100)
      if (kind === 'explore') setEditingId(next[at].id)
      return next[at].id
    } finally {
      setBusyAdd(null)
    }
  }

  async function ensurePlugin(pluginId: string): Promise<boolean> {
    if (!installed.has(pluginId)) {
      const res = await fetch(`${apiBase}/plugins`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId, install: true }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: unknown } | null
        setError(typeof data?.message === 'string' && data.message ? data.message : '安装插件失败')
        return false
      }
      setInstalled((current) => new Set([...current, pluginId]))
      setEnabled((current) => new Set([...current, pluginId]))
      return true
    }
    if (!enabled.has(pluginId)) {
      const res = await fetch(`${apiBase}/plugins`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pluginId, enabled: true }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: unknown } | null
        setError(typeof data?.message === 'string' && data.message ? data.message : '启用插件失败')
        return false
      }
      setEnabled((current) => new Set([...current, pluginId]))
    }
    return true
  }

  const denseHome = space.kind === 'community' && space.homeStyle === 'hc'
  const isDragging = dragPlugin !== null || dragIndex !== null

  function resolveDraggedOption(event: React.DragEvent): AddOption | null {
    const pluginKey =
      event.dataTransfer.getData('application/x-hicomu-plugin') ||
      event.dataTransfer.getData('text/plain')
    return (
      (pluginKey ? addOptions.find((entry) => entry.key === pluginKey) : null) ??
      dragPluginRef.current
    )
  }

  async function addFromPalette(option: AddOption, index = modulesRef.current.length) {
    const id = await addAt(option, index)
    if (id && studioPortal) placeInGridRef.current?.(id)
  }

  const dialogPlugin = moduleDialog && catalogById.get(moduleDialog.module.pluginId)
  return (
    <div
      className={[
        'hc-studio',
        denseHome ? 'hc-home-dense' : '',
        isDragging ? 'hc-studio-dragging' : '',
        'hc-studio-has-aibar',
      ]
        .filter(Boolean)
        .join(' ')}
      data-palette-open={paletteOpen ? 'true' : 'false'}
    >
      <button
        className="hc-studio-fab"
        type="button"
        aria-label="打开插件面板"
        onClick={() => setPaletteOpen((value) => !value)}
      >
        插件
      </button>
      <aside
        ref={paletteRef}
        className="hc-card hc-studio-palette-panel"
        style={palettePos ? { left: palettePos.x, top: palettePos.y, transform: 'none' } : undefined}
      >
        <div className="hc-studio-palette-head">
          <h2 className="hc-section-title">插件</h2>
          <button
            type="button"
            className="hc-studio-palette-grip"
            aria-label="拖动插件面板"
            title="拖动插件面板"
            onPointerDown={startPaletteDrag}
            onPointerMove={movePaletteDrag}
            onPointerUp={endPaletteDrag}
            onPointerCancel={endPaletteDrag}
          >
            ⠿
          </button>
        </div>
        <p className="hc-hint">
          {studioPortal ? '拖到画布添加，或点击放到当前端。' : '拖到主页任意位置，或点击添加到末尾。'}
        </p>
        <div className="hc-studio-palette">
          {addOptions.map((option) => (
            <button
              key={option.key}
              className={
                busyAdd === option.key ? 'hc-module-tile hc-module-tile-busy' : 'hc-module-tile'
              }
              type="button"
              disabled={Boolean(busyAdd) || layoutSaving}
              draggable={!busyAdd && !layoutSaving}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'copy'
                event.dataTransfer.setData('application/x-hicomu-plugin', option.key)
                event.dataTransfer.setData('text/plain', option.key)
                dragPluginRef.current = option
                setDragPlugin(option)
              }}
              onDragEnd={() => {
                dragPluginRef.current = null
                setDragPlugin(null)
                setDragOverIndex(null)
              }}
              onClick={() => void addFromPalette(option)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <Link
          className="hc-text-button"
          href={`/plugins?spaceId=${encodeURIComponent(space.id)}`}
          style={{ alignSelf: 'flex-start', padding: '2px 0' }}
        >
          逛公共插件库 →
        </Link>
        <p className="hc-hint" role="status">
          {saving || layoutSaving ? '正在自动保存…' : message || '改动会自动保存'}
        </p>
        {error ? (
          <p className="hc-error" role="alert">
            {error}
          </p>
        ) : null}
      </aside>

      <SpaceLayerEditor
        apiBase={apiBase}
        customPlugins={liveCustomPlugins}
        backdrop={backdrop}
        overlays={overlays}
        skin={skin}
        contentAlign={contentAlign}
        expertMode={expertMode}
        onToggleExpertMode={setExpertMode}
        onEnsurePlugin={ensurePlugin}
        onChangeBackdrop={updateBackdrop}
        onChangeOverlays={updateOverlays}
        onChangeSkin={updateSkin}
        onChangeContentAlign={updateContentAlign}
        onPreviewThemeChange={setPreviewSkinTheme}
        renderExpertCodeEditor={renderExpertEditor}
      />

      <SpacePluginLayers
        spaceId={space.id}
        spaceKind={space.kind}
        backdrop={backdrop}
        overlays={overlays}
        skin={skin}
        runtimes={liveRuntimes}
        isLiveOverride
        previewUserTheme={previewSkinTheme}
      >
        <div
          className="hc-studio-canvas"
          data-portal-align={contentAlign}
          data-palette-drop={dragPlugin ? 'true' : undefined}
          onDragOver={(event) => {
            event.preventDefault()
            event.dataTransfer.dropEffect = dragPluginRef.current ? 'copy' : 'move'
          }}
          onDrop={(event) => {
            event.preventDefault()
            const option = resolveDraggedOption(event)
            if (option) {
              void addFromPalette(option)
              dragPluginRef.current = null
              setDragPlugin(null)
              setDragOverIndex(null)
            }
          }}
          onClickCapture={(event) => {
            // The canvas is the editor, not a navigation surface; links inside modules are
            // inert so a stray click does not leave with unsaved changes.
            if ((event.target as Element | null)?.closest('.hc-portal-grid a, .hc-studio-block a, .hc-portal-legacy-preview a')) event.preventDefault()
          }}
        >
        {studioPortal ? <>
          {error && <p className="hc-error" role="alert">{error}</p>}
          <PortalLayoutControls portal={studioPortal} contentAlign={contentAlign} onChangeContentAlign={updateContentAlign} busy={saving || layoutSaving || Boolean(busyAdd)} onSave={saveLayouts}
            onPublish={savePublication} onOpenSettings={openModuleSettings} onRemove={removeFromStudio}
            onRegisterPlacer={(placer) => { placeInGridRef.current = placer }}
            onDuplicate={(id) => duplicate(modulesRef.current.findIndex((item) => item.id === id))}
            onUndo={layoutUndo.length > 0 ? () => void saveLayouts(layoutUndo.at(-1) ?? null, true) : undefined}
            proposal={layoutProposal} onProposalDecision={async (confirm) => {
              if (!confirm || (layoutProposal && await saveLayouts(layoutProposal.layouts, false, layoutProposal.expected))) {
                setLayoutProposal(null)
              }
            }}
            space={space} basePath={basePath} streams={streams} memberCount={memberCount} owner={owner}
            blogEnabled={blogEnabled} canWrite={false} showEmpty pluginRuntimes={liveRuntimes}
            modules={(moduleDialog
              ? modules.map((item) => (item.id === moduleDialog.draft.id ? moduleDialog.draft : item))
              : modules
            ).flatMap(({ pluginId, ...module }) => {
              const plugin = catalogById.get(pluginId)
              return plugin && (enabled.has(pluginId) || (pluginId === 'space-header' && !installed.has(pluginId))) ? [{ ...module, plugin }] : []
            })} />
        </> : <>
        {modules.length === 0 && !dragPlugin ? (
          <p className="hc-empty-line">还没有模块。把左侧的插件拖到这里（或点一下）就能添加。</p>
        ) : null}
        {modules.length > 0 || dragPlugin ? (
          modules.map((module, index) => {
            const plugin = catalogById.get(module.pluginId)
            if (!plugin) {
              return (
                <p key={module.id} className="hc-hint">
                  未知模块：{module.pluginId}
                </p>
              )
            }
            const resolved: ResolvedPortalModule = {
              id: module.id,
              plugin,
              mode: module.mode,
              ...(module.title ? { title: module.title } : {}),
              limit: module.limit,
              config: module.config,
            }
            const classNames = [
              'hc-studio-block',
              dragIndex === index ? 'hc-portal-module-dragging' : '',
              dragOverIndex === index && dragIndex !== index ? 'hc-studio-block-drop' : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <div
                key={module.id}
                className={classNames}
                data-editing={editingId === module.id ? 'true' : undefined}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  if (dragIndex !== null || dragPluginRef.current) setDragOverIndex(index)
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  const option = resolveDraggedOption(event)
                  if (option) {
                    void addAt(option, index)
                    dragPluginRef.current = null
                    setDragPlugin(null)
                    setDragOverIndex(null)
                    return
                  }
                  onDrop(index)
                }}
              >
                <div className="hc-studio-block-tools">
                  <span
                    className="hc-drag-handle"
                    draggable
                    title="拖动排序"
                    aria-label="拖动排序"
                    onDragStart={(event) => {
                      setDragIndex(index)
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', String(index))
                    }}
                    onDragEnd={() => {
                      setDragIndex(null)
                      setDragOverIndex(null)
                    }}
                  >
                    ⠿
                  </span>
                  <span className="hc-portal-block-sep" aria-hidden="true" />
                  <button
                    className="hc-portal-action hc-portal-action-primary"
                    type="button"
                    disabled={kind !== 'explore' && (saving || layoutSaving)}
                    onClick={() => {
                      if (kind !== 'explore') { openModuleSettings(module.id); return }
                      const nextOpen = editingId === module.id ? null : module.id
                      setEditingId(nextOpen)
                      if (nextOpen && isCommunityPluginId(module.pluginId)) {
                        setFocusedPluginId(module.pluginId)
                      }
                    }}
                  >
                    {editingId === module.id ? '收起' : '设置'}
                  </button>
                  {module.pluginId !== 'music' && module.pluginId !== 'explore' ? (
                    <button className="hc-portal-action" type="button" onClick={() => duplicate(index)}>
                      复制
                    </button>
                  ) : null}
                  <button className="hc-portal-action hc-portal-action-danger" type="button" onClick={() => remove(index)}>
                    删除
                  </button>
                  {kind === 'explore' && module.config.registeredOnly === true ? (
                    <span className="hc-badge">仅注册可见</span>
                  ) : null}
                </div>

                <PortalModuleView
                  space={space}
                  module={resolved}
                  stream={streams.find((entry) => entry.moduleId === module.id)}
                  basePath={basePath}
                  memberCount={memberCount}
                  owner={owner}
                  blogEnabled={blogEnabled}
                  canWrite={false}
                  showEmpty
                  pluginRuntimes={liveRuntimes}
                />

                {kind === 'explore' && editingId === module.id ? (
                  <div className="hc-studio-block-settings">
                    <PortalModuleFields draft={module} plugin={plugin} kind={kind} apiBase={apiBase} spaceId={space.id}
                      uploading={uploadingId === module.id} update={(patch) => update(index, patch)}
                      onUpload={(mediaKind, file) => void uploadInline(module.id, mediaKind, file)}
                      expertEditor={expertMode ? renderExpertEditor(plugin.id) : null} />
                  </div>
                ) : null}
              </div>
            )
          })
        ) : null}

        {dragPlugin && (
          <div
            className="hc-studio-block hc-studio-block-drop"
            onDragOver={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onDrop={(event) => {
              event.preventDefault()
              event.stopPropagation()
              const option = resolveDraggedOption(event)
              if (option) {
                void addAt(option, modulesRef.current.length)
                dragPluginRef.current = null
                setDragPlugin(null)
                setDragOverIndex(null)
              }
            }}
          >
            <div className="hc-studio-block-tools">
              <span className="hc-hint">松手添加「{dragPlugin.label}」到此处</span>
            </div>
            <p className="hc-empty-line">松开鼠标即可放置到底部。</p>
          </div>
        )}
        </>}
        </div>
      </SpacePluginLayers>

      {moduleDialog && dialogPlugin && (
        <PortalModuleSettingsDialog key={moduleDialog.module.id} module={moduleDialog.module}
          plugin={dialogPlugin} kind={kind} apiBase={apiBase} spaceId={space.id}
          onUpload={uploadPortalMedia}
          onDraftChange={(draft) => setModuleDialog((current) => (current && current.module.id === draft.id && current.draft !== draft ? { ...current, draft } : current))}
          onCancel={() => setModuleDialog(null)}
          onSave={(module) => saveModuleSettings(moduleDialog.expected, module)}
          expertEditor={expertMode ? renderExpertEditor(dialogPlugin.id) : null} />
      )}

      <SpaceAiBar
        spaceId={space.id}
        spaceName={space.name}
        isSiteAdmin={false}
        focusedPluginId={focusedPluginId}
        focusedPluginName={
          focusedPluginId ? liveCustomPlugins.find((p) => p.id === focusedPluginId)?.name : undefined
        }
        onFocusPlugin={setFocusedPluginId}
        siteAiDefault={siteAiDefault}
        canUndo={undoStack.length > 0}
        onUndo={handleUndo}
        onApplied={handleAiApplied}
        onLayoutProposal={initialPortal ? setLayoutProposal : undefined}
      />
    </div>
  )
}

'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { isCommunityPluginId } from '@/lib/plugin-catalog'
import { defaultConfigFromSchema } from '@/lib/community-plugin-shared'
import { SPACE_HEADER_STYLES, spaceHeaderConfig } from '@/lib/space-header'
import {
  MAX_TEXT_BLOCK_LENGTH,
  TEXT_BLOCK_ALIGNS,
  TEXT_BLOCK_SIZES,
  textBlockConfig,
} from '@/lib/text-block'
import {
  MAX_IMAGE_ALT,
  MAX_IMAGE_CAPTION,
  imageBlockConfig,
} from '@/lib/image-block'
import { MAX_MUSIC_ARTIST, MAX_MUSIC_TITLE, musicBlockConfig } from '@/lib/music-block'
import { isAudioMediaUrl, isCommunityMediaUrl } from '@/lib/media-url'
import {
  MAX_MODULE_TITLE,
  MAX_PORTAL_LIMIT,
  PORTAL_PRESETS,
  clampPortalLimit,
  makeModule,
  moduleModesFor,
  starterModules,
} from '@/lib/portal-modules'
import type {
  PluginManifest,
  PortalConfig,
  PortalLayouts,
  PortalModule,
  PortalModuleMode,
  PortalPreset,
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
import { SchemaForm } from './SchemaForm'
import { SpaceLayerEditor } from './SpaceLayerEditor'
import { SpacePluginLayers, type SerializedPluginRuntime } from './SpacePluginLayers'
import { ExpertPluginEditor } from './ExpertPluginEditor'
import { SpaceAiBar, type SpaceAiAppliedPayload } from './SpaceAiBar'

const PRESET_LABEL: Record<PortalPreset, string> = {
  entry: '入口列表',
  stream: '单列信息流',
  grid: '双列卡片',
  hc: 'HC 风格',
}

const MODE_LABEL: Record<PortalModuleMode, string> = {
  entry: '入口',
  stream: '信息流',
  widget: '嵌入小部件',
  header: '头部',
  chat: '群聊入口',
  text: '固定文字',
  image: '图片',
  music: '音乐',
  explore: '公开内容',
}

const ALIGN_LABEL: Record<string, string> = {
  left: '左对齐',
  center: '居中',
  right: '右对齐',
}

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
  customPlugins?: PluginManifest[]
  pluginRuntimes?: Record<string, SerializedPluginRuntime>
  siteAiDefault?: { configured: boolean; providerId?: string; model?: string }
}) {
  const [modules, setModules] = useState<PortalModule[]>(initialModules)
  const [preset, setPreset] = useState<PortalPreset | undefined>(initialPreset)
  const [backdrop, setBackdrop] = useState<SpaceBackdropConfig | null>(initialBackdrop)
  const [overlays, setOverlays] = useState<SpaceOverlayConfig[]>(initialOverlays)
  const [skin, setSkin] = useState<SpaceSkinConfig | null>(initialSkin)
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
    }>
  >([])
  const backdropRef = useRef<SpaceBackdropConfig | null>(initialBackdrop)
  const overlaysRef = useRef<SpaceOverlayConfig[]>(initialOverlays)
  const skinRef = useRef<SpaceSkinConfig | null>(initialSkin)
  const [installed, setInstalled] = useState<Set<string>>(new Set(installedIds))
  const [enabled, setEnabled] = useState<Set<string>>(new Set(enabledIds))
  const [editingId, setEditingId] = useState<string | null>(null)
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
  const [savedLayouts, setSavedLayouts] = useState(initialPortal?.layouts)
  const [showGrid, setShowGrid] = useState(Boolean(initialPortal?.layouts))
  const [layoutSaving, setLayoutSaving] = useState(false)
  const layoutSavingRef = useRef(false)
  const [layoutUndo, setLayoutUndo] = useState<Array<PortalLayouts | null>>([])
  const [layoutProposal, setLayoutProposal] = useState<SpaceAgentLayoutProposal | null>(null)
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
      setSavedLayouts(result.portal.layouts)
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
      setSavedLayouts(result.portal.layouts)
      setLayoutUndo((history) => undo ? history.slice(0, -1) : [...history.slice(-14), expected.layouts ?? null])
      setMessage('已保存布局')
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

  function pushUndoSnapshot() {
    setUndoStack((prev) => [
      ...prev.slice(-14),
      {
        modules: JSON.parse(JSON.stringify(modulesRef.current)) as PortalModule[],
        preset: presetRef.current,
        backdrop: backdropRef.current ? JSON.parse(JSON.stringify(backdropRef.current)) : null,
        overlays: JSON.parse(JSON.stringify(overlaysRef.current)) as SpaceOverlayConfig[],
        skin: skinRef.current ? JSON.parse(JSON.stringify(skinRef.current)) : null,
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
      setModules(snap.modules)
      setPreset(snap.preset)
      setBackdrop(snap.backdrop)
      setOverlays(snap.overlays)
      setSkin(snap.skin)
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
    setSavedLayouts(nextPortal.layouts)
    modulesRef.current = nextPortal.modules
    presetRef.current = nextPortal.preset
    backdropRef.current = nextPortal.backdrop ?? null
    overlaysRef.current = nextPortal.overlays ?? []
    skinRef.current = nextPortal.skin ?? null
    setModules(nextPortal.modules)
    setPreset(nextPortal.preset)
    setBackdrop(nextPortal.backdrop ?? null)
    setOverlays(nextPortal.overlays ?? [])
    setSkin(nextPortal.skin ?? null)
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

  function updateModule(moduleId: string, patch: (module: PortalModule) => PortalModule) {
    commit(modulesRef.current.map((module) => (module.id === moduleId ? patch(module) : module)))
  }

  async function uploadImage(moduleId: string, file: File | undefined) {
    if (!file || uploadingId) return
    setUploadingId(moduleId)
    setError('')
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch(`${apiBase}/media`, { method: 'POST', body: form })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: unknown } | null
        setError(typeof data?.message === 'string' && data.message ? data.message : '图片上传失败')
        return
      }
      const data = (await res.json().catch(() => ({}))) as { url?: unknown }
      if (!isCommunityMediaUrl(data.url, space.id)) {
        setError('图片上传失败')
        return
      }
      updateModule(moduleId, (current) => ({
        ...current,
        config: { ...current.config, src: data.url },
      }))
    } catch {
      setError('图片上传失败')
    } finally {
      setUploadingId(null)
    }
  }

  async function uploadMusic(moduleId: string, file: File | undefined) {
    if (!file || uploadingId) return
    setUploadingId(moduleId)
    setError('')
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch(`${apiBase}/media`, { method: 'POST', body: form })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { message?: unknown } | null
        setError(typeof data?.message === 'string' && data.message ? data.message : '音乐上传失败')
        return
      }
      const data = (await res.json().catch(() => ({}))) as { url?: unknown }
      if (!isAudioMediaUrl(data.url, space.id)) {
        setError('音乐上传失败')
        return
      }
      updateModule(moduleId, (current) => ({
        ...current,
        config: { ...current.config, src: data.url },
      }))
    } catch {
      setError('音乐上传失败')
    } finally {
      setUploadingId(null)
    }
  }

  function duplicate(index: number) {
    const current = modulesRef.current
    const next = [...current]
    next.splice(index + 1, 0, cloneModule(current[index]))
    commit(next, presetRef.current, 100)
  }

  function remove(index: number) {
    commit(
      modulesRef.current.filter((_, i) => i !== index),
      presetRef.current,
      100,
    )
  }

  function applyStarter(next: PortalPreset) {
    commit(starterModules(next, [...enabled], kind, newId), next, 100)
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
      setEditingId(next[at].id)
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
        <p className="hc-hint">拖到主页任意位置，或点击添加到末尾。</p>
        <div className="hc-studio-palette">
          {addOptions.map((option) => (
            <button
              key={option.key}
              className={
                busyAdd === option.key ? 'hc-module-tile hc-module-tile-busy' : 'hc-module-tile'
              }
              type="button"
              draggable={!busyAdd}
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
              onClick={() => void addAt(option, modulesRef.current.length)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {kind !== 'explore' ? (
          <div className="hc-portal-starters">
            <span className="hc-hint">起始布局：</span>
            {PORTAL_PRESETS.map((value) => (
              <button
                key={value}
                className="hc-text-button"
                type="button"
                onClick={() => applyStarter(value)}
              >
                {PRESET_LABEL[value]}
              </button>
            ))}
          </div>
        ) : null}
        <p className="hc-hint">{saving ? '保存中…' : '改动会自动保存'}</p>
        <Link
          className="hc-text-button"
          href={`/plugins?spaceId=${encodeURIComponent(space.id)}`}
          style={{ alignSelf: 'flex-start', padding: '2px 0' }}
        >
          逛公共插件库 →
        </Link>
        {message ? (
          <p className="hc-hint" role="status">
            {message}
          </p>
        ) : null}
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
        expertMode={expertMode}
        onToggleExpertMode={setExpertMode}
        onEnsurePlugin={ensurePlugin}
        onChangeBackdrop={updateBackdrop}
        onChangeOverlays={updateOverlays}
        onChangeSkin={updateSkin}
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
          onDragOver={(event) => {
            event.preventDefault()
            event.dataTransfer.dropEffect = dragPluginRef.current ? 'copy' : 'move'
          }}
          onDrop={(event) => {
            event.preventDefault()
            const option = resolveDraggedOption(event)
            if (option) {
              void addAt(option, modulesRef.current.length)
              dragPluginRef.current = null
              setDragPlugin(null)
              setDragOverIndex(null)
            }
          }}
          onClickCapture={(event) => {
            // The canvas is the editor, not a navigation surface; links inside modules are
            // inert so a stray click does not leave with unsaved changes.
            if ((event.target as Element | null)?.closest('a')) event.preventDefault()
          }}
        >
        {initialPortal && (
          <div className="hc-portal-layout-toolbar">
            <button type="button" className="hc-text-button" disabled={layoutSaving} onClick={() => setShowGrid((open) => !open)}>
              {showGrid ? '管理模块' : '快速开始与双端布局'}
            </button>
            {showGrid && layoutUndo.length > 0 && (
              <button type="button" className="hc-text-button" disabled={saving || layoutSaving} onClick={() => void saveLayouts(layoutUndo.at(-1) ?? null, true)}>撤销布局变更</button>
            )}
          </div>
        )}
        {initialPortal && showGrid ? (
          <PortalLayoutControls saved={savedLayouts} busy={saving || layoutSaving} onSave={saveLayouts}
            proposal={layoutProposal} onProposalDecision={async (confirm) => {
              if (!confirm || (layoutProposal && await saveLayouts(layoutProposal.layouts, false, layoutProposal.expected))) {
                setLayoutProposal(null)
              }
            }}
            space={space} basePath={basePath} streams={streams} memberCount={memberCount} owner={owner}
            blogEnabled={blogEnabled} canWrite showEmpty pluginRuntimes={liveRuntimes}
            modules={modules.flatMap(({ pluginId, ...module }) => {
              const plugin = catalogById.get(pluginId)
              return plugin && (enabled.has(pluginId) || (pluginId === 'space-header' && !installed.has(pluginId))) ? [{ ...module, plugin }] : []
            })} />
        ) : <>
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
            const headerConfig = spaceHeaderConfig(module.config)
            const textConfig = textBlockConfig(module.config)
            const imageConfig = imageBlockConfig(module.config)
            const musicConfig = musicBlockConfig(module.config)
            const streamLayout = module.config.layout === 'grid' ? 'grid' : 'list'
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
                  <button
                    className="hc-text-button"
                    type="button"
                    onClick={() => {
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
                    <button className="hc-text-button" type="button" onClick={() => duplicate(index)}>
                      复制
                    </button>
                  ) : null}
                  <button className="hc-text-button" type="button" onClick={() => remove(index)}>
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

                {editingId === module.id ? (
                  <div className="hc-studio-block-settings">
                    {module.mode !== 'header' &&
                    module.mode !== 'image' &&
                    module.mode !== 'music' &&
                    module.mode !== 'explore' ? (
                      <label className="hc-field">
                        标题
                        <input
                          className="hc-input"
                          value={module.title ?? ''}
                          maxLength={MAX_MODULE_TITLE}
                          placeholder={module.mode === 'text' ? '小标题（可选）' : plugin.name}
                          onChange={(event) =>
                            update(index, (current) => ({
                              ...current,
                              ...(event.target.value ? { title: event.target.value } : { title: undefined }),
                            }))
                          }
                        />
                      </label>
                    ) : null}

                    {module.mode === 'text' ? (
                      <>
                        <label className="hc-field hc-studio-text-field">
                          文字
                          <textarea
                            className="hc-textarea"
                            rows={5}
                            maxLength={MAX_TEXT_BLOCK_LENGTH}
                            placeholder="写一段固定文字，换行会保留"
                            value={typeof module.config.text === 'string' ? module.config.text : ''}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, text: event.target.value },
                              }))
                            }
                          />
                        </label>
                        <label className="hc-field">
                          对齐
                          <select
                            className="hc-input"
                            value={textConfig.align}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, align: event.target.value },
                              }))
                            }
                          >
                            {TEXT_BLOCK_ALIGNS.map((value) => (
                              <option key={value} value={value}>
                                {ALIGN_LABEL[value]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="hc-field">
                          字号
                          <select
                            className="hc-input"
                            value={textConfig.size}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, size: Number(event.target.value) },
                              }))
                            }
                          >
                            {[...new Set([...TEXT_BLOCK_SIZES, textConfig.size])]
                              .sort((a, b) => a - b)
                              .map((value) => (
                                <option key={value} value={value}>
                                  {value}px
                                </option>
                              ))}
                          </select>
                        </label>
                        <label className="hc-checkbox">
                          <input
                            type="checkbox"
                            checked={Boolean(textConfig.color)}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: {
                                  ...current.config,
                                  color: event.target.checked
                                    ? (textConfig.color ?? '#3b82f6')
                                    : null,
                                },
                              }))
                            }
                          />
                          自定义颜色
                        </label>
                        {textConfig.color ? (
                          <input
                            className="hc-color-input"
                            type="color"
                            value={textConfig.color}
                            aria-label="文字颜色"
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, color: event.target.value },
                              }))
                            }
                          />
                        ) : null}
                      </>
                    ) : null}

                    {module.mode === 'image' ? (
                      <>
                        {isCommunityMediaUrl(imageConfig.src, space.id) ? (
                          <img className="hc-image-block-preview" src={imageConfig.src} alt="" />
                        ) : (
                          <p className="hc-hint">还没有图片。</p>
                        )}
                        <label className="hc-field hc-studio-text-field">
                          上传图片
                          <input
                            className="hc-input"
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            disabled={uploadingId === module.id}
                            onChange={(event) => {
                              const file = event.target.files?.[0]
                              event.target.value = ''
                              void uploadImage(module.id, file)
                            }}
                          />
                        </label>
                        {isCommunityMediaUrl(imageConfig.src, space.id) ? (
                          <button
                            className="hc-text-button"
                            type="button"
                            onClick={() =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, src: null },
                              }))
                            }
                          >
                            移除图片
                          </button>
                        ) : null}
                        <label className="hc-field">
                          说明
                          <input
                            className="hc-input"
                            value={imageConfig.caption}
                            maxLength={MAX_IMAGE_CAPTION}
                            placeholder="图片下方的说明（可选）"
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, caption: event.target.value },
                              }))
                            }
                          />
                        </label>
                        <label className="hc-field">
                          替代文字
                          <input
                            className="hc-input"
                            value={imageConfig.alt}
                            maxLength={MAX_IMAGE_ALT}
                            placeholder="图片加载失败时显示（可选）"
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, alt: event.target.value },
                              }))
                            }
                          />
                        </label>
                      </>
                    ) : null}

                    {module.mode === 'music' ? (
                      <>
                        {isAudioMediaUrl(musicConfig.src, space.id) ? (
                          <audio
                            className="hc-music-preview"
                            controls
                            preload="metadata"
                            src={musicConfig.src}
                          />
                        ) : (
                          <p className="hc-hint">还没有上传音乐。</p>
                        )}
                        <label className="hc-field hc-studio-text-field">
                          上传音乐
                          <input
                            className="hc-input"
                            type="file"
                            accept="audio/mpeg,audio/mp4,audio/ogg,audio/wav,audio/flac,.mp3,.m4a,.ogg,.wav,.flac"
                            disabled={uploadingId === module.id}
                            onChange={(event) => {
                              const file = event.target.files?.[0]
                              event.target.value = ''
                              void uploadMusic(module.id, file)
                            }}
                          />
                        </label>
                        <label className="hc-field">
                          曲名
                          <input
                            className="hc-input"
                            value={musicConfig.title}
                            maxLength={MAX_MUSIC_TITLE}
                            placeholder="播放器标题（可选）"
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, title: event.target.value },
                              }))
                            }
                          />
                        </label>
                        <label className="hc-field">
                          作者
                          <input
                            className="hc-input"
                            value={musicConfig.artist}
                            maxLength={MAX_MUSIC_ARTIST}
                            placeholder="歌手 / 作者（可选）"
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, artist: event.target.value },
                              }))
                            }
                          />
                        </label>
                        {isAudioMediaUrl(musicConfig.src, space.id) ? (
                          <button
                            className="hc-text-button"
                            type="button"
                            onClick={() =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, src: null },
                              }))
                            }
                          >
                            移除音乐
                          </button>
                        ) : null}
                      </>
                    ) : null}

                    {isCommunityPluginId(plugin.id) ? (
                      <div className="hc-studio-custom-settings">
                        <label className="hc-field">
                          呈现形态
                          <select
                            className="hc-input"
                            value={module.mode}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                mode: event.target.value as PortalModuleMode,
                              }))
                            }
                          >
                            <option value="widget">直接嵌入</option>
                            <option value="entry">跳转入口</option>
                          </select>
                        </label>
                        {module.mode === 'widget' ? (
                          <>
                            <label className="hc-checkbox">
                              <input
                                type="checkbox"
                                checked={module.config.hideTitle === true}
                                onChange={(event) =>
                                  update(index, (current) => ({
                                    ...current,
                                    config: { ...current.config, hideTitle: event.target.checked },
                                  }))
                                }
                              />
                              隐藏外层标题框
                            </label>
                            <label className="hc-field">
                              沙箱高度 (px，留空自适应)
                              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                <input
                                  className="hc-input"
                                  type="number"
                                  min={80}
                                  max={1600}
                                  step={10}
                                  placeholder="自适应"
                                  value={
                                    typeof module.config.widgetHeight === 'number' &&
                                    module.config.widgetHeight > 0
                                      ? module.config.widgetHeight
                                      : ''
                                  }
                                  onChange={(event) => {
                                    const raw = event.target.value.trim()
                                    const parsed = raw ? Number(raw) : NaN
                                    update(index, (current) => {
                                      const next = { ...current.config }
                                      if (Number.isFinite(parsed) && parsed > 0) {
                                        next.widgetHeight = Math.max(80, Math.min(1600, Math.round(parsed)))
                                      } else {
                                        delete next.widgetHeight
                                      }
                                      return { ...current, config: next }
                                    })
                                  }}
                                />
                                {typeof module.config.widgetHeight === 'number' &&
                                module.config.widgetHeight > 0 ? (
                                  <button
                                    type="button"
                                    className="hc-text-button"
                                    onClick={() =>
                                      update(index, (current) => {
                                        const next = { ...current.config }
                                        delete next.widgetHeight
                                        return { ...current, config: next }
                                      })
                                    }
                                  >
                                    恢复自适应
                                  </button>
                                ) : null}
                              </div>
                            </label>
                          </>
                        ) : null}
                        <SchemaForm
                          schema={plugin.configSchema}
                          value={module.config}
                          onChange={(nextConfig) =>
                            update(index, (current) => ({
                              ...current,
                              config: {
                                ...nextConfig,
                                ...(current.config.hideTitle ? { hideTitle: true } : {}),
                                ...(typeof current.config.widgetHeight === 'number' && current.config.widgetHeight > 0
                                  ? { widgetHeight: current.config.widgetHeight }
                                  : {}),
                                ...(current.config.registeredOnly ? { registeredOnly: true } : {}),
                              },
                            }))
                          }
                          mediaUploadUrl={`${apiBase}/media`}
                        />
                        {expertMode ? renderExpertEditor(plugin.id) : null}
                      </div>
                    ) : null}

                    {moduleModesFor(plugin.id).includes('stream') ? (
                      <label className="hc-field">
                        呈现
                        <select
                          className="hc-input"
                          value={module.mode}
                          onChange={(event) =>
                            update(index, (current) => ({
                              ...current,
                              mode: event.target.value as PortalModuleMode,
                              config:
                                event.target.value === 'stream' && !current.config.layout
                                  ? { ...current.config, layout: 'list' }
                                  : current.config,
                            }))
                          }
                        >
                          <option value="entry">入口</option>
                          <option value="stream">信息流</option>
                        </select>
                      </label>
                    ) : null}

                    {module.mode === 'explore' ? (
                      <label className="hc-field">
                        条数
                        <input
                          className="hc-input"
                          type="number"
                          min={1}
                          max={MAX_PORTAL_LIMIT}
                          value={module.limit}
                          onChange={(event) =>
                            update(index, (current) => ({
                              ...current,
                              limit: clampPortalLimit(Number(event.target.value)),
                            }))
                          }
                        />
                      </label>
                    ) : null}

                    {module.mode === 'stream' ? (
                      <>
                        <label className="hc-field">
                          条数
                          <input
                            className="hc-input"
                            type="number"
                            min={1}
                            max={MAX_PORTAL_LIMIT}
                            value={module.limit}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                limit: clampPortalLimit(Number(event.target.value)),
                              }))
                            }
                          />
                        </label>
                        <label className="hc-field">
                          排列
                          <select
                            className="hc-input"
                            value={streamLayout}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, layout: event.target.value },
                              }))
                            }
                          >
                            <option value="list">单列列表</option>
                            <option value="grid">双列卡片</option>
                          </select>
                        </label>
                      </>
                    ) : null}

                    {module.mode === 'header' ? (
                      <>
                        <label className="hc-field">
                          样式
                          <select
                            className="hc-input"
                            value={headerConfig.style}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, style: event.target.value },
                              }))
                            }
                          >
                            {SPACE_HEADER_STYLES.map((value) => (
                              <option key={value} value={value}>
                                {value === 'hero' ? '大横幅' : value === 'hc' ? 'HC 品牌条' : '简洁'}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="hc-checkbox">
                          <input
                            type="checkbox"
                            checked={headerConfig.showIntro}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, showIntro: event.target.checked },
                              }))
                            }
                          />
                          显示简介
                        </label>
                        {kind === 'community' ? (
                          <label className="hc-checkbox">
                            <input
                              type="checkbox"
                              checked={headerConfig.showMemberCount}
                              onChange={(event) =>
                                update(index, (current) => ({
                                  ...current,
                                  config: { ...current.config, showMemberCount: event.target.checked },
                                }))
                              }
                            />
                            显示成员数
                          </label>
                        ) : null}
                        <label className="hc-checkbox">
                          <input
                            type="checkbox"
                            checked={headerConfig.showCompose}
                            onChange={(event) =>
                              update(index, (current) => ({
                                ...current,
                                config: { ...current.config, showCompose: event.target.checked },
                              }))
                            }
                          />
                          显示写文章入口
                        </label>
                      </>
                    ) : null}

                    {kind === 'explore' ? (
                      <label className="hc-checkbox">
                        <input
                          type="checkbox"
                          checked={module.config.registeredOnly === true}
                          onChange={(event) =>
                            update(index, (current) => ({
                              ...current,
                              config: { ...current.config, registeredOnly: event.target.checked },
                            }))
                          }
                        />
                        仅注册用户可预览（未登录隐藏）
                      </label>
                    ) : null}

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
        onLayoutProposal={initialPortal ? (proposal) => {
          setLayoutProposal(proposal)
          setShowGrid(true)
        } : undefined}
      />
    </div>
  )
}

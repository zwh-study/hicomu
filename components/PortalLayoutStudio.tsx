'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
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
  PortalModule,
  PortalModuleMode,
  PortalPreset,
  Space,
  SpaceKind,
  User,
} from '@/lib/types'
import type { ExploreItem } from '@/lib/explore'
import type { PortalStream } from '@/lib/portal'
import type { ResolvedPortalModule } from '@/lib/portal-config'
import { PortalModuleView } from './PortalModules'

const PRESET_LABEL: Record<PortalPreset, string> = {
  entry: '入口列表',
  stream: '单列信息流',
  grid: '双列卡片',
  hc: 'HC 风格',
}

const MODE_LABEL: Record<PortalModuleMode, string> = {
  entry: '入口',
  stream: '信息流',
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
  catalog,
  installedIds,
  enabledIds,
  streams,
  exploreItems,
  exploreViewer,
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
  /** Every module-capable plugin, installed or not; adding one installs it. */
  catalog: PluginManifest[]
  installedIds: string[]
  enabledIds: string[]
  /** Server slices for the saved list; new modules show an empty block until refresh. */
  streams: PortalStream[]
  /** Public items for the site-wide explore stream preview. */
  exploreItems?: ExploreItem[]
  exploreViewer?: boolean
}) {
  const [modules, setModules] = useState<PortalModule[]>(initialModules)
  const [preset, setPreset] = useState<PortalPreset | undefined>(initialPreset)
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
  const pending = useRef<{ modules: PortalModule[]; preset?: PortalPreset } | null>(null)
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
  const router = useRouter()

  useEffect(() => {
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
    }
  }, [])

  const catalogById = new Map(catalog.map((plugin) => [plugin.id, plugin]))
  type AddOption = { key: string; pluginId: string; mode: PortalModuleMode; label: string }
  // One tile per plugin (label is just the plugin name). The block's own 设置 switches a
  // stream plugin between entry/stream; two tiles for the same plugin only added noise.
  // Music and the site-wide explore feed are one-per-space: hide the tile once present.
  const hasMusic = modules.some((module) => module.pluginId === 'music')
  const hasExplore = modules.some((module) => module.pluginId === 'explore')
  const addOptions: AddOption[] = catalog
    .filter(
      (plugin) =>
        (plugin.id !== 'music' || !hasMusic) && (plugin.id !== 'explore' || !hasExplore),
    )
    .map((plugin) => ({
      key: `${plugin.id}:${moduleModesFor(plugin.id)[0]}`,
      pluginId: plugin.id,
      mode: moduleModesFor(plugin.id)[0],
      label: plugin.name,
    }))

  async function flush() {
    if (savingRef.current) return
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

  function scheduleSave(
    nextModules: PortalModule[],
    nextPreset = presetRef.current,
    delay = 450,
  ) {
    pending.current = { modules: nextModules, preset: nextPreset }
    setSaving(true)
    setMessage('')
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void flush(), delay)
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
      next.splice(
        at,
        0,
        makeModule({
          id: newId(),
          pluginId: option.pluginId,
          mode: option.mode,
          ...(option.pluginId === 'explore' ? { limit: 20 } : {}),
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
  return (
    <div
      className={denseHome ? 'hc-studio hc-home-dense' : 'hc-studio'}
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
        <p className="hc-hint">拖到主页任意位置添加；点一下加到末尾。</p>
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

      <div
        className="hc-studio-canvas"
        onClickCapture={(event) => {
          // The canvas is the editor, not a navigation surface; links inside modules are
          // inert so a stray click does not leave with unsaved changes.
          if ((event.target as Element | null)?.closest('a')) event.preventDefault()
        }}
      >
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
                  if (dragIndex !== null || dragPluginRef.current) setDragOverIndex(index)
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const pluginKey = event.dataTransfer.getData('application/x-hicomu-plugin')
                  const option = pluginKey
                    ? addOptions.find((entry) => entry.key === pluginKey)
                    : dragPluginRef.current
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
                    onClick={() => setEditingId(editingId === module.id ? null : module.id)}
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
                  exploreItems={exploreItems}
                  exploreViewer={exploreViewer}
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

                  </div>
                ) : null}
              </div>
            )
          })
        ) : null}

        {dragPlugin && (
          <div className="hc-studio-block hc-studio-block-drop">
            <div className="hc-studio-block-tools">
              <span className="hc-hint">松手添加「{dragPlugin.label}」</span>
            </div>
            <p className="hc-empty-line">拖到你想放的位置。</p>
          </div>
        )}
      </div>
    </div>
  )
}

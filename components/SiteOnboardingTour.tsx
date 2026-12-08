'use client'

import { useCallback, useEffect, useState } from 'react'

interface TourStep {
  id: string
  kicker: string
  title: string
  body: string
  /** CSS selectors tried in order; the first visible element is highlighted. */
  selectors: string[]
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    kicker: '欢迎来到 HiComu',
    title: '30 秒摸熟这里',
    body: 'HiComu 是一个「社区 + 个人家」双层空间。接下来按顺序带你认一认各个区域，随时可以跳过，以后也能在「我的」里重开。',
    selectors: [],
  },
  {
    id: 'community',
    kicker: '导航 · 社区',
    title: '同好扎堆的小圈子',
    body: '「社区」里可以群聊、刷动态、玩大家做的小程序。切换不同社区时，整个页面主题色都会跟着换。',
    selectors: ['.hc-side a[href="/communities"]', '.hc-topbar-nav a[href="/communities"]', '.hc-tabs a[href="/communities"]'],
  },
  {
    id: 'blog-qa',
    kicker: '内容 · 博客与问答',
    title: '多处同步 & 安心提问',
    body: '在社区或家里写博客时勾选「发布位置」，一篇文章能同时挂在多个空间，改一处全同步；发动态或提问还支持匿名。',
    selectors: ['.hc-side a[href="/communities"]', '.hc-topbar-nav a[href="/communities"]', '.hc-tabs a[href="/communities"]'],
  },
  {
    id: 'messages',
    kicker: '导航 · 消息与私友',
    title: '一对一私聊，5 分钟内可撤回',
    body: '在「我的 → 好友」加上私友就能在「消息」里私聊，就算退出同一社区关系也保留（HC 社区成员默认互为私友）。发错消息长按或右键，5 分钟内支持撤回。',
    selectors: ['.hc-side a[href="/messages"]', '.hc-topbar-nav a[href="/messages"]', '.hc-tabs a[href="/messages"]'],
  },
  {
    id: 'explore',
    kicker: '导航 · 探索',
    title: '全站公开内容广场',
    body: '「探索」会汇总大家公开分享的博客、问答、小程序和可加入社区。如果你更喜欢清静，也可以在「我的 → 设置」里关掉它。',
    selectors: ['.hc-side a[href="/explore"]', '.hc-topbar-nav a[href="/explore"]', '.hc-tabs a[href="/explore"]'],
  },
  {
    id: 'me-feedback',
    kicker: '导航 · 我的与反馈',
    title: '个人中心、反馈与重开引导',
    body: '点进「我的」可管理好友、公共插件库与偏好设置；展开底部的「关于与协议 → 联系我们与反馈」可提交建议或报错，想重看引导也在这里。',
    selectors: ['.hc-side a[href="/me"]', '.hc-topbar-nav a[href="/me"]', '.hc-tabs a[href="/me"]'],
  },
  {
    id: 'plugins',
    kicker: '顶栏 · 插件与创作模式',
    title: '用插件自由拼装页面',
    body: '点亮顶栏「✦ 创作模式」，用自然语言就能让 AI 帮你改皮肤、加动态背景或做小挂件；也可以到「我的 → 公共插件库」直接挑选现成插件。',
    selectors: ['.hc-creator-toggle'],
  },
  {
    id: 'home',
    kicker: '个人 · 「家」',
    title: '每个账号自带一个家',
    body: '从「我的 → 我的家」（地址 /h/你的HC号）进入你的专属小窝，可以摆文字块、图片、音乐和个人博客，支持仅自己/朋友/公开；点任何人的头像都能去串门。',
    selectors: ['.hc-topbar-right .hc-user', '.hc-side a[href="/me"]', '.hc-tabs a[href="/me"]'],
  },
]

interface Rect {
  top: number
  left: number
  width: number
  height: number
}

function findVisibleRect(selectors: string[]): Rect | null {
  if (typeof window === 'undefined' || selectors.length === 0) return null
  for (const sel of selectors) {
    const nodes = document.querySelectorAll(sel)
    for (const node of nodes) {
      const r = node.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        return { top: r.top, left: r.left, width: r.width, height: r.height }
      }
    }
  }
  return null
}

function computeCardPosition(rect: Rect | null): React.CSSProperties {
  if (typeof window === 'undefined') {
    return { top: 120, left: 24 }
  }
  const vw = window.innerWidth
  const vh = window.innerHeight
  const cardW = Math.min(360, vw - 24)
  const cardH = 230
  const centered = {
    top: Math.max(12, Math.round((vh - cardH) / 2)),
    left: Math.max(12, Math.round((vw - cardW) / 2)),
  }

  if (!rect) return centered

  // Prefer right of sidebar items if there is room
  if (rect.left < vw * 0.35 && rect.left + rect.width + 18 + cardW <= vw - 12) {
    const top = Math.max(16, Math.min(vh - cardH - 16, rect.top - 8))
    return { top, left: rect.left + rect.width + 16 }
  }
  // Prefer below topbar items
  if (rect.top < vh * 0.4 && rect.top + rect.height + 16 + cardH <= vh - 12) {
    const left = Math.max(12, Math.min(vw - cardW - 12, rect.left + rect.width / 2 - cardW / 2))
    return { top: rect.top + rect.height + 14, left }
  }
  // Prefer above bottom-tab items
  if (rect.top - 16 - cardH >= 12) {
    const left = Math.max(12, Math.min(vw - cardW - 12, rect.left + rect.width / 2 - cardW / 2))
    return { top: Math.max(12, rect.top - cardH - 14), left }
  }
  return centered
}

export function SiteOnboardingTour({
  initialDone,
  onActiveChange,
}: {
  initialDone: boolean
  onActiveChange?: (active: boolean) => void
}) {
  const [open, setOpen] = useState(!initialDone)
  const [stepIndex, setStepIndex] = useState(0)
  const [targetRect, setTargetRect] = useState<Rect | null>(null)
  const [saving, setSaving] = useState(false)

  const step = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0]

  const measure = useCallback(() => {
    setTargetRect(findVisibleRect(step.selectors))
  }, [step])

  useEffect(() => {
    if (!open) return
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [open, measure])

  useEffect(() => {
    onActiveChange?.(open)
  }, [open, onActiveChange])

  useEffect(() => {
    function onStartTour() {
      setStepIndex(0)
      setOpen(true)
    }
    window.addEventListener('hicomu:start-tour', onStartTour)
    return () => window.removeEventListener('hicomu:start-tour', onStartTour)
  }, [])

  const finishTour = useCallback(async () => {
    setOpen(false)
    if (saving) return
    setSaving(true)
    try {
      await fetch('/api/prefs', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ onboardingDone: true }),
      })
    } catch {
      // Ignore network errors; local UI already closed.
    } finally {
      setSaving(false)
    }
  }, [saving])

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') void finishTour()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, finishTour])

  if (!open) return null

  const isFirst = stepIndex === 0
  const isLast = stepIndex === TOUR_STEPS.length - 1
  const pad = 6
  const boxStyle: React.CSSProperties | null = targetRect
    ? {
        top: Math.max(4, targetRect.top - pad),
        left: Math.max(4, targetRect.left - pad),
        width: targetRect.width + pad * 2,
        height: targetRect.height + pad * 2,
      }
    : null

  return (
    <div className="hc-tour-root" role="dialog" aria-modal="true" aria-label="站内新手引导">
      {boxStyle ? (
        <div className="hc-tour-spotlight" style={boxStyle} aria-hidden="true" />
      ) : (
        <div className="hc-tour-backdrop" aria-hidden="true" />
      )}
      <div className="hc-tour-card" style={computeCardPosition(targetRect)}>
        <header className="hc-tour-head">
          <span className="hc-ann-kicker">{step.kicker}</span>
          <button
            type="button"
            className="hc-text-button hc-tour-skip"
            onClick={() => void finishTour()}
          >
            跳过引导
          </button>
        </header>
        <h2 className="hc-tour-title">{step.title}</h2>
        <p className="hc-tour-body">{step.body}</p>
        <footer className="hc-tour-foot">
          <span className="hc-tour-progress">
            {stepIndex + 1} / {TOUR_STEPS.length}
          </span>
          <div className="hc-tour-actions">
            {!isFirst ? (
              <button
                type="button"
                className="hc-text-button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              >
                上一步
              </button>
            ) : null}
            <button
              type="button"
              className="hc-button"
              onClick={() => {
                if (isLast) void finishTour()
                else setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1))
              }}
            >
              {isLast ? '开始体验' : '下一步'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}

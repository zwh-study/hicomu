'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  PROGRAM_DATA_KEYS_MAX,
  PROGRAM_DATA_KEY_MAX,
  PROGRAM_DATA_NAMESPACE_MAX,
  PROGRAM_SHARED_KEY_MAX,
  PROGRAM_SHARED_VALUE_MAX,
} from '@/lib/program-limits'
import {
  MSG_CLEAR,
  MSG_EXTERNAL,
  MSG_EXTERNAL_RESULT,
  MSG_FLUSH,
  MSG_HELLO,
  MSG_OPS,
  MSG_SHARED,
  MSG_SHARED_RESULT,
  createStoreBridge,
  type StoreUsage,
} from '@/lib/sandbox-store-bridge'
import { injectBeforeUserCode, sandboxStoreScript, type StoreInit } from '@/lib/sandbox-store-sdk'
/* 零依赖、两端共用：宿主这一道与服务端那一份**必须同一条判据**，见那个文件顶上 */
import { safeExternalUrl } from '@/lib/external-url'

/**
 * 跑用户上传的 HTML —— **全站唯一一处执行小程序代码的地方**。
 *
 * 跑起来、作者自己预览、管理员审核预览，三处都走这一个组件。刻意只有一份：
 * 这条边界上出错一次就够致命，多一个副本就多一处可能要修的地方。
 *
 * ★★ 三条不能碰的规矩 ★★
 *
 * 1. **sandbox 里绝不能加 `allow-same-origin`。**
 *    它跟 `allow-scripts` 一起给，等于**没设防** —— 文档回到本站源，脚本能自己
 *    把 sandbox 属性摘掉、重载成普通页面，于是 cookie、localStorage、本站接口
 *    全部够得着。少了它，这份文档是不透明源（opaque origin）：拿不到登录态、
 *    读不到站内数据、也调不了本站路由。
 *    允许的只有：跑脚本、alert/confirm（小玩具常用）、表单提交 —— 都是盒子内的事。
 *
 * 2. **内容走 `srcDoc`，不走 URL。**
 *    给 iframe 一个本站的 URL 就等于给了一个可被直接打开的地址：谁在标签页里
 *    访问它（审核的管理员首当其冲），那份 HTML 就成了本站的文档。见
 *    app/api/programs/html/route.ts 顶部那段 —— 正文只以 JSON 发出来。
 *
 * 3. **别给 `allow-popups` / `allow-top-navigation` / `allow-downloads`。**
 *    跳转一律留在盒子里；能往外开窗、能下载文件，就成了钓鱼跳板。
 *
 * 盒子里**联网是通的**（图片、CDN、fetch 外站都行）—— 沙箱挡的是「碰本站」，
 * 不是「碰网络」。这一点是有意的：小程序就是一份普通网页，除了碰不到本站，别的都随它。
 *
 * ---- 唯一一个例外：两套存储 ----
 *
 * 「不提供任何站内接口」这条，后来因为「小程序得能存下一点东西」开了一个口子
 * （lib/program-data.ts、lib/program-shared.ts、app/api/programs/{store,shared}），
 * **只开这一个**，而且只有三个动词：读、写、清。形状是：
 *
 *   个人存储（只有我看得到）  盒子 postMessage 上报改动 → 宿主转发 → 结果回给盒子
 *   共享存储（一个小程序一格）盒子发一条请求 → 宿主转发 → **等着**结果回来（见下）
 *
 * 三条自我约束（改这个组件时别破坏）：
 *   - **只认自己这个 iframe 的消息**（`ev.source === iframe.contentWindow`）。
 *     页面上别的东西 —— 包括**另一个小程序** —— 也能往 window 发消息，不认人就等于
 *     把存储接口开给了所有盒子。
 *   - 消息里**没有 programId、没有用户名**：id 是这个组件挂载时拿到的那个，
 *     用户从 session 来（服务端自己认）。盒子说什么都换不了自己的格子。
 *   - 递过来的东西**先当不可信**：形状、条数、长度在这儿再卡一道，再往服务端送
 *     （服务端还有一道，两道都不省）。
 *
 * 攒包、差分、重试在宿主那一半（sandbox-store-bridge.ts）—— 盒子会不打招呼就消失，
 * 个人存储那最后一下改动得留在宿主手里。共享存储是「问一句答一句」的（写要 await），
 * 所以在这儿直接转，不经桥。
 *
 * `programId` 有没有，决定这一跑落不落盘：
 *   - 有 → 取数据、注入、回写，个人存储是「我 × 这一份」、共享存储是「这一份」。
 *   - 没有 → 只在盒子内存里（管理员审核预览、还没提交过的新建预览），共享存储也用不了。
 * 取数据失败（或游客）也退化成「只有内存」，但**照常把小程序跑起来** ——
 * 存储坏了不该白屏。
 */
/**
 * 让沙箱**发不出声音**。
 *
 * 用户在 HTML 里 `new Audio()` 或 `new AudioContext()` 就能外放（2026-09-19
 * 用户报的）。沙箱的 sandbox 属性里没有「禁声」这一项，所以只能从 API 上下手 ——
 * 把发声的那几个入口换成哑的，**注入在用户代码之前**，他们覆不回来。
 *
 * 不拦 `HTMLMediaElement.prototype.play` 之外的东西（比如 video），因为那几样
 * 本来就是无声的常见用法；真遇到漏网的再说。
 */
const SILENCE_SCRIPT = `<script>(function(){
  function mute(){ return undefined }
  try {
    window.Audio = function(){ return { play: mute, pause: mute, addEventListener: mute, load: mute, cloneNode: function(){ return this } } }
  } catch (e) {}
  try {
    var AC = function(){ throw new Error('沙箱里不允许发声') }
    window.AudioContext = AC
    window.webkitAudioContext = AC
  } catch (e) {}
  try {
    HTMLMediaElement.prototype.play = function(){ return Promise.resolve() }
  } catch (e) {}
})()</script>`

export default function ProgramSandbox({
  html,
  title,
  className,
  spaceId,
  programId,
  canExternal = false,
  onUsage,
}: {
  html: string
  title: string
  className?: string
  /** The community that owns this program. */
  spaceId: string
  /** 有 = 这一跑的数据落盘（个人存储存到「我 × 这一份」、共享存储是这一份共用的）；没有 = 只在内存里 */
  programId?: string
  /** 这一份准不准调 `hez.openExternal`（跳站外）。**默认不准**，管理员按份开，见 lib/program-external.ts */
  canExternal?: boolean
  /** 个人存储的用量（打开时一次、每次落盘成功后一次） */
  onUsage?: (usage: StoreUsage) => void
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  /** null = 还在取数据，先别渲染 iframe */
  const [init, setInit] = useState<StoreInit | null>(null)
  /**
   * 小程序请求跳站外、正等着用户点头的那一条。
   *
   * 用 state 而不是直接 `window.confirm`：那是浏览器原生弹窗，在这套横屏壳里
   * 又丑又挡不住（而且 /play 上完全两个样子）。自己画一个，样式跟站里其它确认框一个路子。
   */
  const [pendingExternal, setPendingExternal] = useState<{ rid: number; url: string } | null>(null)
  /** 「复制链接」刚点过：按钮上回一句「已复制」 */
  const [copiedExternal, setCopiedExternal] = useState(false)
  const usageRef = useRef(onUsage)
  useEffect(() => {
    usageRef.current = onUsage
  })

  useEffect(() => {
    let alive = true
    if (!programId) {
      setInit(memoryOnly(''))
      return
    }
    setInit(null)
    void (async () => {
      /*
       * 两格**并行**取：串行的话打开一个小程序要多等一趟往返，而两趟都是同一台机器上的
       * 小 JSON。个人存储失败就退化成「只有内存」，共享存储失败就是「共享存储用不了」——
       * 哪个坏了都不该把小程序挡住。
       */
      const [store, shared] = await Promise.all([
        getJSON(`/api/communities/${encodeURIComponent(spaceId)}/programs/${encodeURIComponent(programId ?? '')}/store`),
        getJSON(`/api/communities/${encodeURIComponent(spaceId)}/programs/${encodeURIComponent(programId ?? '')}/shared`),
      ])
      if (!alive) return

      const values = store?.body?.values
      const personalOk =
        store !== null &&
        store.ok &&
        typeof values === 'object' &&
        values !== null &&
        !Array.isArray(values)

      const sharedOk = shared !== null && shared.ok && isSnapshot(shared.body)

      setInit({
        values: personalOk ? (values as Record<string, string>) : {},
        used: num(store?.body?.used),
        /* 「这一格的上限」是本地的常量（服务端不再下发额度）—— 见 lib/program-limits.ts */
        total: PROGRAM_DATA_NAMESPACE_MAX,
        persist: personalOk,
        ...(personalOk
          ? {}
          : {
              /* 游客（403）跟「暂时取不到」不是一回事，话得说准 */
              note:
                store?.status === 403
                  ? '游客身份存不了数据（注册之后就能存），这次的数据不会保存'
                  : '存储暂时取不到，这次的数据不会保存',
            }),
        shared: sharedOk
          ? {
              kv: (shared!.body!.kv ?? {}) as Record<string, unknown>,
              lists: (shared!.body!.lists ?? {}) as Record<string, unknown>,
            }
          : { kv: {}, lists: {} },
        sharedOk,
        me: typeof shared?.body?.me === 'string' ? shared.body.me : '',
        sharedUsed: num(shared?.body?.used),
        sharedTotal: num(shared?.body?.total),
        ...(sharedOk ? {} : { sharedNote: '共享存储现在用不了（没取到数据）' }),
        /* 跳站外的授权：**由调用方从 /api/programs/html 那条响应里带进来**
           （跟 whitelisted 一个路子 —— 要跑的那一刻正需要它，别为它多发一次请求）。
           预览（没有 programId）永远 false：没有「这一份」，也就没有授权可言。
           ★ 这里**不许**再 && 别的东西（曾经 && personalOk）：外链权限与「个人存储取没取到」
             是两码事，捆在一起就会「管理员放行了、存储抖一下/取不到 → 静默没权限」，
             而小程序那边只看到一句「没有跳转站外的权限」—— 2026-10-02 用户报的就是这个。 */
        canExternal: canExternal === true,
      })
    })()
    return () => {
      alive = false
    }
  }, [programId, spaceId])

  useEffect(() => {
    if (!init?.persist) return
    const bridge = createStoreBridge({
      values: init.values,
      used: init.used,
      total: init.total,
      post: (msg) => frameRef.current?.contentWindow?.postMessage(msg, '*'),
      send: async (body, { keepalive }) => {
        const res = await fetch(`/api/communities/${encodeURIComponent(spaceId)}/programs/${encodeURIComponent(programId ?? '')}/store`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: programId, ...body }),
          /* keepalive 只在包小的时候带（见 bridge 里的 KEEPALIVE_MAX_BYTES） */
          ...(keepalive ? { keepalive: true } : {}),
        })
        const data = (await res.json().catch(() => null)) as unknown
        return { status: res.status, data }
      },
      onUsage: (usage) => usageRef.current?.(usage),
    })

    function replyShared(frame: HTMLIFrameElement, rid: number, result: Record<string, unknown>) {
      frame.contentWindow?.postMessage({ __hez: MSG_SHARED_RESULT, rid, ...result }, '*')
    }

    function onMessage(ev: MessageEvent) {
      const frame = frameRef.current
      /* ★ 认人：不是这个盒子里发出来的，一律当没看见 */
      if (!frame || ev.source !== frame.contentWindow) return
      const data = ev.data as Record<string, unknown> | null
      if (!data || typeof data !== 'object') return

      if (data.__hez === MSG_OPS) {
        const ops = readOps(data)
        if (ops) bridge.onOps(ops.set ?? null, ops.remove ?? null)
        return
      }
      if (data.__hez === MSG_CLEAR) {
        bridge.onClear()
        return
      }
      if (data.__hez === MSG_FLUSH) {
        bridge.onFlushRequest()
        return
      }
      if (data.__hez === MSG_HELLO) {
        bridge.onHello()
        return
      }
      if (data.__hez === MSG_EXTERNAL) {
        const rid = typeof data.rid === 'number' ? data.rid : -1
        const reply = (result: Record<string, unknown>) =>
          frame.contentWindow?.postMessage({ __hez: MSG_EXTERNAL_RESULT, rid, ...result }, '*')
        /*
         * ★ 两道判断，缺一不可，而且都在**宿主**这一侧（盒子说什么是不可信的）：
         *   ① **地址合法** —— 只放 http / https。网址是小程序给的，等于不可信输入，
         *      `javascript:` 那种等于在自家页面上执行它的代码。
         *   ② **这一份有授权** —— 默认谁都没给，管理员按份开（lib/program-external.ts）。
         *      服务端那道名单是同一件事的另一半，不靠这一处拦（浏览器里的一切都绕得过）。
         */
        const url = safeExternalUrl(data.url)
        if (!url) {
          reply({ ok: false, error: '这个网址打不开（只支持 http 和 https）' })
          return
        }
        if (init?.canExternal !== true) {
          reply({ ok: false, error: '这一份小程序没有跳转站外的权限' })
          return
        }
        /* 交给用户点头 —— 结果在下面的按钮里回给盒子 */
        setPendingExternal({ rid, url })
        return
      }
      if (data.__hez === MSG_SHARED) {
        const rid = typeof data.rid === 'number' ? data.rid : -1
        const req = readSharedReq(data)
        if (!req) {
          replyShared(frame, rid, { ok: false, error: '数据形状不对' })
          return
        }
        void (async () => {
          try {
            /* refresh 是读：走 GET，不占写限速，也不该被当成一次「发言」 */
            if (req.op === 'refresh') {
              const res = await fetch(
                `/api/communities/${encodeURIComponent(spaceId)}/programs/${encodeURIComponent(programId ?? '')}/shared`,
              )
              const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
              if (res.ok && body) {
                replyShared(frame, rid, { ok: true, data: body, used: body.used, total: body.total })
              } else {
                replyShared(frame, rid, { ok: false, error: str(body?.error) ?? '刷新失败' })
              }
              return
            }
            const payload = JSON.stringify({ id: programId, ...req })
            const res = await fetch(`/api/communities/${encodeURIComponent(spaceId)}/programs/${encodeURIComponent(programId ?? '')}/shared`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: payload,
              /* 发完就走人（用户可能马上返回）——包小就带 keepalive 兜住 */
              ...(payload.length <= 60_000 ? { keepalive: true } : {}),
            })
            const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
            if (res.ok && body?.ok === true) {
              replyShared(frame, rid, {
                ok: true,
                data: body.data ?? null,
                used: body.used,
                total: body.total,
              })
            } else {
              replyShared(frame, rid, { ok: false, error: str(body?.error) ?? '操作失败' })
            }
          } catch {
            replyShared(frame, rid, { ok: false, error: '网络连接失败，请重试' })
          }
        })()
        return
      }
    }

    /* 页面被关掉：把个人存储还没落盘的那包发出去 */
    function onPageHide() {
      bridge.onFlushRequest()
    }

    /*
     * 切到后台（换标签页、手机切走）：也别等那 300ms 的攒包了，立刻发。
     *
     * 浏览器会把**后台页面的定时器**节流到一秒一次甚至更少 —— 而我们的落盘正好挂在
     * 定时器上。不等它，切走的瞬间就把这一包送出去，省得用户回来前那点改动悬着
     * （真机验过：后台窗口的写入比前台晚一拍）。
     */
    function onVisibility() {
      if (document.visibilityState === 'hidden') bridge.onFlushRequest()
    }

    window.addEventListener('message', onMessage)
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisibility)
    /* 打开时先报一次用量：这份以前存过东西的话，运行页那条细线一进来就该看得见 */
    usageRef.current?.(bridge.usage())

    return () => {
      window.removeEventListener('message', onMessage)
      window.removeEventListener('pagehide', onPageHide)
      document.removeEventListener('visibilitychange', onVisibility)
      /* 卸载（点返回、切视图）：桥会顺手把没落盘的那包发掉 */
      bridge.dispose()
    }
  }, [init, programId, spaceId])

  const srcDoc = useMemo(
    () => (init ? injectBeforeUserCode(html, SILENCE_SCRIPT + sandboxStoreScript(init)) : null),
    [html, init],
  )

  /* 数据还没到：占位的白块得是同一个 className，不然会看到一次布局跳动 */
  if (srcDoc === null) return <div className={className} />

  /** 回一条「跳转这件事没成」，顺手把对话框收掉 */
  function replyExternal(ok: boolean, error?: string) {
    const p = pendingExternal
    if (!p) return
    setPendingExternal(null)
    frameRef.current?.contentWindow?.postMessage(
      { __hez: MSG_EXTERNAL_RESULT, rid: p.rid, ...(ok ? { ok: true } : { ok: false, error: error ?? '没有打开' }) },
      '*',
    )
  }

  function confirmExternal() {
    const p = pendingExternal
    if (!p) return
    /*
     * 开新窗口全靠这颗 <a> **自己的导航** —— 不 preventDefault，也不自己 window.open：
     *   · window.open(url,'_blank','noopener') 带着 noopener 时**必定返回 null**，
     *     判不出成没成；再叠一次锚点导航就是开两个标签页。
     *   · 用户直接点的链接属于导航，弹窗拦截管不着 —— 这是最稳的一条。
     *
     * ★★ 但**绝不能在这一拍把对话框收掉**（2026-10-02 用户报「普通浏览器也开不出来」）：
     *   setPendingExternal(null) 会立刻重渲染、把刚点的那颗 <a> 从 DOM 里摘走，
     *   而浏览器的默认导航是在事件派发**之后**才跑 —— 有浏览器（Chrome 在内）会因为
     *   元素已经不在文档里而**取消这次导航**。老代码是 <button>+window.open，
     *   没有锚点导航，所以只有换成链接之后才会踩到，而且是「只有普通浏览器复现」。
     *   所以：回执**同步**发（小程序那边立刻知道），对话框**下一拍**再收。
     */
    frameRef.current?.contentWindow?.postMessage(
      { __hez: MSG_EXTERNAL_RESULT, rid: p.rid, ok: true },
      '*',
    )
    setTimeout(() => setPendingExternal(null), 0)
  }

  /**
   * 复制那条网址（壳里把新窗口禁死时的唯一出路：让用户自己粘到浏览器里）。
   *
   * ★ 两条路：`navigator.clipboard` **只在安全上下文（https / localhost）才有** ——
   *   本站线上是 http://IP:3000，它压根不存在 ✗。所以必须有那条老办法
   *   （临时 textarea + execCommand('copy')，http 下照常能用）。
   */
  function copyExternalUrl() {
    const p = pendingExternal
    if (!p) return
    const done = (ok: boolean) => setCopiedExternal(ok)
    const legacy = (): boolean => {
      try {
        const el = document.createElement('textarea')
        el.value = p.url
        el.style.position = 'fixed'
        el.style.opacity = '0'
        document.body.appendChild(el)
        el.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(el)
        return ok
      } catch {
        return false
      }
    }
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(p.url).then(
        () => done(true),
        () => done(legacy()),
      )
      return
    }
    done(legacy())
  }

  return (
    <>
      <iframe
        ref={frameRef}
        className={className}
        title={title}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-modals allow-forms"
        referrerPolicy="no-referrer"
      />

      {/*
       * 「这个小程序想打开一个网页」—— 用户 2026-09-30 要的：跳出去之前先问一声。
       * 样式**自带**（hc-sbx- 前缀），不依赖 AppShell 那份 .rt-confirm* ——
       * 因为 /play 是壳外面的第二条路由，那边压根没有那几条（照 ProgrammePage 里
       * 那几个对话框的现状抄过来的话，在 /play 上会是没样式的裸框）。
       */}
      {pendingExternal && (
        <>
          <style>{EXTERNAL_CSS}</style>
          <div className="hc-sbx-mask" onClick={() => replyExternal(false, '用户没有打开')}>
            <div className="hc-sbx-dlg" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <p className="hc-sbx-title">这个小程序想打开一个网页</p>
              <p className="hc-sbx-url">{pendingExternal.url}</p>
              <p className="hc-sbx-hint">打开后会跳到站外，就不在本站里了。看清楚再决定。</p>
              <div className="hc-sbx-acts">
                <button type="button" className="hc-sbx-btn" onClick={() => replyExternal(false, '用户没有打开')}>
                  不打开
                </button>
                {/* 壳里把新窗口禁死时的兜底：让用户自己把网址粘到浏览器里
                    （2026-10-02：有人的环境连链接点击都开不出新窗口） */}
                <button
                  type="button"
                  className="hc-sbx-btn"
                  onClick={copyExternalUrl}
                  title="打不开时点这里，手动粘到浏览器"
                >
                  {copiedExternal ? '已复制 ✓' : '复制链接'}
                </button>
                {/*
                  ★ 「打开」是**真链接**，不是光靠 window.open（2026-10-02 改）：
                  onClick 里先试 window.open（能成就不让链接再开一次），被拦就放行
                  链接自己的导航 —— 用户直接点的链接属于导航，弹窗拦截通常管不着。
                */}
                <a
                  className="hc-sbx-btn hc-sbx-btn-go"
                  href={pendingExternal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={confirmExternal}
                >
                  打开
                </a>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  )
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null
}

function memoryOnly(note: string): StoreInit {
  return {
    values: {},
    used: 0,
    total: PROGRAM_DATA_NAMESPACE_MAX,
    persist: false,
    ...(note === '' ? {} : { note }),
    shared: { kv: {}, lists: {} },
    sharedOk: false,
    me: '',
    sharedUsed: 0,
    sharedTotal: 0,
    canExternal: false,
  }
}

/** 共享存储快照的形状够不够用（服务端给的，但客户端这边也当外来的东西看） */
function isSnapshot(body: Record<string, unknown> | null): boolean {
  return (
    body !== null &&
    typeof body.kv === 'object' &&
    body.kv !== null &&
    typeof body.lists === 'object' &&
    body.lists !== null
  )
}

/** 取一小包 JSON。失败返回 null（调用方按「这一格用不了」处理） */
async function getJSON(url: string): Promise<{ ok: boolean; status: number; body: Record<string, unknown> } | null> {
  try {
    const res = await fetch(url)
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return { ok: res.ok, status: res.status, body: {} }
    return { ok: res.ok, status: res.status, body }
  } catch {
    return null
  }
}

/**
 * 把盒子递过来的那包**个人存储**改动读成能给桥的形状。
 *
 * 盒子里的脚本是我们注入的，但**盒子也跑着用户上传的代码** —— 它随时能自己
 * postMessage 一包假的过来。所以这里对形状、条数、长度全部重来一遍，
 * 不合规就整包丢掉（不给服务端，也不给盒子任何「部分成功」的错觉）。
 */
function readOps(data: { set?: unknown; remove?: unknown }): { set?: Record<string, string>; remove?: string[] } | null {
  const ops: { set?: Record<string, string>; remove?: string[] } = {}

  if (data.set !== undefined) {
    if (typeof data.set !== 'object' || data.set === null || Array.isArray(data.set)) return null
    const entries = Object.entries(data.set as Record<string, unknown>)
    if (entries.length > PROGRAM_DATA_KEYS_MAX) return null
    const set: Record<string, string> = {}
    for (const [key, value] of entries) {
      if (typeof value !== 'string') return null
      if (key === '' || key.length > PROGRAM_DATA_KEY_MAX) return null
      // 这里是字符数的快筛，字节口径以服务端为准（中文一个字符三个字节）。
      // 单值 64KB 那道上限 2026-10-04 取消了，快筛退到「整格上限」这个粗口径 ——
      // 超过它的值一定进不了，就在这里挡住；刚好卡线的由服务端定夺。
      if (value.length > PROGRAM_DATA_NAMESPACE_MAX) return null
      set[key] = value
    }
    ops.set = set
  }

  if (data.remove !== undefined) {
    if (!Array.isArray(data.remove) || data.remove.some((k) => typeof k !== 'string')) return null
    if (data.remove.length > PROGRAM_DATA_KEYS_MAX) return null
    ops.remove = data.remove as string[]
  }

  if (ops.set === undefined && ops.remove === undefined) return null
  return ops
}

/**
 * 把盒子递过来的**共享存储**操作读成能给服务端的形状。
 *
 * 跟个人存储一样：盒子里的用户代码能自己发一包假的过来，所以算子（op）白名单、
 * 字段类型、长度都在这儿重来一遍。**归属不在里面** —— id 是这个组件挂载时拿到的
 * 那一个，用户由服务端从 session 认，盒子伪造不了。
 */
function readSharedReq(data: Record<string, unknown>): Record<string, unknown> | null {
  const op = typeof data.op === 'string' ? data.op : ''
  if (!['set', 'remove', 'append', 'del', 'inc', 'clear', 'refresh'].includes(op)) return null
  if (op === 'clear' || op === 'refresh') return { op }

  const key = data.key
  if (typeof key !== 'string' || key === '' || key.length > PROGRAM_SHARED_KEY_MAX) return null

  if (op === 'set' || op === 'append') {
    const value = data.value
    if (typeof value !== 'string') return null
    // 字符数快筛，字节口径以服务端为准
    if (value.length > PROGRAM_SHARED_VALUE_MAX) return null
    return { op, key, value }
  }
  if (op === 'del') {
    const entryId = data.entryId
    if (typeof entryId !== 'string' || entryId === '') return null
    return { op, key, entryId }
  }
  if (op === 'inc') {
    const by = data.by
    if (typeof by !== 'number' || !Number.isFinite(by)) return null
    return { op, key, by }
  }
  return { op, key }
}

/* ---------------- 「想打开一个网页」那个确认框的样式 ----------------
   自带一份（hc-sbx- 前缀），**不依赖 AppShell 那份 .rt-confirm***：
   /play 是壳外面的第二条路由，那边没有 .rt-confirm 那几条 —— 照抄的话
   会在 /play 上变成一个没样式的裸框（ProgramPage 里几个对话框今天就是这样）。
   ⚠️ 模板字符串里：注释不能有反引号、不能有小于号（见 README）。 */
const EXTERNAL_CSS = `
.hc-sbx-mask {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: rgba(0, 0, 0, .35);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.hc-sbx-dlg {
  width: min(430px, 100%);
  max-height: 100%;
  overflow-y: auto;
  padding: 18px 18px 14px;
  border-radius: 14px;
  background: var(--hc-surface, #fff);
  color: var(--hc-text, #1f2937);
  box-shadow: 0 14px 40px rgba(0, 0, 0, .22);
}
.hc-sbx-title { margin: 0 0 10px; font-size: 15px; font-weight: 600; }
/* 网址单独摆一块、能换行：让人**看清要去哪**再决定 —— 这是这个框存在的全部意义 */
.hc-sbx-url {
  margin: 0 0 10px;
  padding: 9px 11px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--hc-text, #1f2937) 8%, var(--hc-surface, #fff));
  color: var(--hc-text, #1f2937);
  font-size: 12.5px;
  line-height: 1.5;
  word-break: break-all;
}
.hc-sbx-hint { margin: 0 0 14px; font-size: 12.5px; line-height: 1.5; color: color-mix(in srgb, var(--hc-text, #1f2937) 65%, transparent); }
.hc-sbx-acts { display: flex; justify-content: flex-end; gap: 8px; }
.hc-sbx-btn {
  appearance: none;
  display: inline-block;
  padding: 8px 16px;
  border: none;
  border-radius: 9px;
  background: color-mix(in srgb, var(--hc-text, #1f2937) 8%, var(--hc-surface, #fff));
  color: var(--hc-text, #1f2937);
  font-size: 14px;
  font-family: inherit;
  line-height: 1.4;
  text-decoration: none;
  cursor: pointer;
}
.hc-sbx-btn-go { background: var(--hc-primary, #1a7f4b); color: #fff; }
/* 网址本身也要能选中（复制按钮失灵时的最后一条路：手动选、手动粘） */
.hc-sbx-url { user-select: all; -webkit-user-select: all; }
`

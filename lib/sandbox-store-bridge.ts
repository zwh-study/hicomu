/**
 * 存储桥的**宿主那一半**：拿着权威镜像，负责攒包、差分、重试、落盘。
 *
 * 为什么这些事在宿主做、而不在沙箱里做（沙箱那份只管上报事件，见 sandbox-store-sdk.ts）：
 *
 *   盒子会**不打招呼就消失** —— 点返回被 React 卸载、自己 `location.reload()`、
 *   父页面关掉。而「最后那一下改动」恰恰最该保住。宿主是个普通页面：卸载有
 *   `pagehide`/effect cleanup、重试有定时器、请求能用 keepalive 收尾。
 *   上报是**微任务**级的（几乎立刻），所以「改了但没报出去」那个窗口小到可以忽略。
 *
 * 这里不碰 DOM、不碰 React：纯状态机，可以单独用假定时器/假发送端测
 * （tests/sandbox-store-bridge.test.ts）。SandboxFrame 只负责把它接起来。
 *
 * 两份状态：
 *   confirmed —— 服务端**已经确认**长什么样（差分就对着它算）
 *   mirror    —— 现在长什么样（含还没落盘的改动）
 * 发出去的那一包，永远等于「mirror 和 confirmed 的差」；因为差分是幂等的
 * （重发、限流后重试、页面恢复后补发都安全），所以「最多晚一点」，不会写丢。
 */
import { MSG_CLEAR, MSG_RESULT, MSG_SYNC } from './sandbox-store-sdk'

/** keepalive 那一发能带多大的包（规范上是 64KB，留点余量） */
export const KEEPALIVE_MAX_BYTES = 60_000

export interface StorePostBody {
  set?: Record<string, string>
  remove?: string[]
  clear?: boolean
}

export interface StoreUsage {
  /** 这个人在全站小程序数据里用了多少（含还没落盘的；跨小程序没有总额度，纯粹是给界面看的数字） */
  used: number
  /** **这一格**的字节上限（2026-10-04 起由调用方从 lib/program-limits.ts 传进来；0 = 不限） */
  total: number
  /** **这一格**自己多大（运行页那条细线显示的就是它） */
  mine: number
}

export interface StoreBridgeOptions {
  /** 打开时取回来的那一格 */
  values: Record<string, string>
  used: number
  total: number
  /** 发一包给服务端（实现里用 apiFetch）。返回 HTTP 状态和解析好的 body */
  send: (
    body: StorePostBody,
    opts: { keepalive: boolean },
  ) => Promise<{ status: number; data: unknown }>
  /** 给盒子发消息（实现里是 frame.contentWindow.postMessage） */
  post: (msg: unknown) => void
  /** 用量有变化：打开时一次、每次落盘成功后一次 */
  onUsage?: (usage: StoreUsage) => void
  /** 攒多久发一包（默认 300ms） */
  debounceMs?: number
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

export interface StoreBridge {
  /** 盒子说：这些 key 变成了这些值 / 这些 key 没了 */
  onOps(set: Record<string, string> | null, remove: string[] | null): void
  /** 盒子说：清空这一格 */
  onClear(): void
  /** 盒子说：我现在就要落盘（它自己要走了） */
  onFlushRequest(): void
  /** 盒子说：我（重新）起来了 —— 把权威镜像灌回去 */
  onHello(): void
  /** 现在有多少用量（给运行页那条细线） */
  usage(): StoreUsage
  /** 卸载：清掉定时器，把还没落盘的那包用 keepalive 发出去 */
  dispose(): void
}

export function createStoreBridge(options: StoreBridgeOptions): StoreBridge {
  const debounceMs = options.debounceMs ?? 300
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer))
  const encoder = new TextEncoder()

  const confirmed = new Map(Object.entries(options.values))
  const mirror = new Map(Object.entries(options.values))
  /** 这一格已经被要求整格清空、但还没落盘 */
  let clearPending = false
  /** 清空的批次号：飞行途中又来一次清空时，别把新的那次当成旧的抹掉 */
  let clearEpoch = 0

  let used = options.used
  let total = options.total
  let timer: ReturnType<typeof setTimeout> | null = null
  let inflight = false
  let backoff = 1000
  let disposed = false
  /**
   * 上一次失败是「重试也没用」那种（值太大、条数太多、登录失效）。
   *
   * 得有这么个闸：不然后面那个 `finally` 会看到「还有没发出去的东西」又排一包 ——
   * 而那一包注定一样失败，于是每 300ms 打一次接口，成了热循环。
   * 等小程序下一次改动（或者用户点清空）再放行。
   */
  let blocked = false

  function bytesOf(map: Map<string, string>): number {
    let n = 0
    for (const [k, v] of map) n += encoder.encode(k).length + encoder.encode(v).length
    return n
  }

  function usage(): StoreUsage {
    const mine = bytesOf(mirror)
    /* 服务端那个数字对应的是 confirmed 那个状态，所以要把「还没落盘的增量」补上 */
    let estimate = used + mine - bytesOf(confirmed)
    if (estimate < 0) estimate = 0
    /*
     * ★ 不按 total 夹：total 现在是**这一格**的上限，而 used 是**跨小程序**的总数
     *   （2026-10-04 起跨小程序没有总账）——两个口径不同，夹了就是假数。
     */
    return { used: estimate, total, mine }
  }

  function report(): void {
    options.onUsage?.(usage())
  }

  /** 要发的那一包；没什么可发就返回 null */
  function buildBody(): StorePostBody | null {
    if (clearPending) {
      /* 清空之后服务端那一格应该长成镜像现在这个样子 —— 一次说清楚，不靠两个包 */
      return { clear: true, set: Object.fromEntries(mirror) }
    }
    const set: Record<string, string> = {}
    for (const [k, v] of mirror) {
      if (confirmed.get(k) !== v) set[k] = v
    }
    const remove: string[] = []
    for (const k of confirmed.keys()) {
      if (!mirror.has(k)) remove.push(k)
    }
    if (Object.keys(set).length === 0 && remove.length === 0) return null
    return { set, remove }
  }

  function schedule(delay = debounceMs): void {
    if (disposed || blocked || timer !== null) return
    timer = setTimer(() => {
      timer = null
      void flush()
    }, delay)
  }

  /** 4xx（除了限流）重试是白搭：值太大、条数太多、登录失效都得人来处理 */
  function isFatal(status: number): boolean {
    return status === 400 || status === 401 || status === 403 || status === 404 || status === 413
  }

  async function flush(): Promise<void> {
    if (disposed || inflight) return
    const body = buildBody()
    if (!body) return

    const payload = JSON.stringify(body)
    const keepalive = payload.length <= KEEPALIVE_MAX_BYTES
    const snapshot = new Map(mirror)
    const sentClearEpoch = clearEpoch

    inflight = true
    try {
      const { status, data } = await options.send(body, { keepalive })
      const ok = status >= 200 && status < 300 && (data as { ok?: unknown } | null)?.ok === true
      if (ok) {
        confirmed.clear()
        for (const [k, v] of snapshot) confirmed.set(k, v)
        if (sentClearEpoch === clearEpoch) clearPending = false
        const info = data as { used?: unknown; total?: unknown }
        if (typeof info.used === 'number') used = info.used
        if (typeof info.total === 'number') total = info.total
        backoff = 1000
        options.post({ __hez: MSG_RESULT, ok: true, used, total })
        report()
      } else {
        const message = (data as { error?: unknown } | null)?.error
        const error = typeof message === 'string' ? message : '保存失败'
        const fatal = isFatal(status)
        if (fatal) blocked = true
        options.post({ __hez: MSG_RESULT, ok: false, error, fatal })
        if (!fatal) retryLater()
      }
    } catch {
      options.post({ __hez: MSG_RESULT, ok: false, error: '网络连接失败，稍后自动重试', fatal: false })
      retryLater()
    } finally {
      inflight = false
      /* 这一包在飞的时候镜像又变了 → 再排一包 */
      if (!disposed && buildBody()) schedule()
    }
  }

  function retryLater(): void {
    schedule(backoff)
    backoff = Math.min(backoff * 2, 8000)
  }

  return {
    onOps(set, remove) {
      for (const [k, v] of Object.entries(set ?? {})) mirror.set(k, v)
      for (const k of remove ?? []) mirror.delete(k)
      /* 又动了 —— 上一轮「重试也没用」的结论作废，再试一次（比如删掉点大东西腾地方） */
      blocked = false
      schedule()
    },

    onClear() {
      mirror.clear()
      clearPending = true
      clearEpoch += 1
      blocked = false
      schedule()
    },

    onFlushRequest() {
      /* 盒子要走：别等防抖了，马上发（包小就带 keepalive，页面正被关掉也发得出去） */
      if (timer !== null) {
        clearTimer(timer)
        timer = null
      }
      void flush()
    },

    /*
     * 盒子每次（重新）起来都会喊一声。第一次是多余的（数据本来就注入对了），
     * 但**它自己 location.reload() / 表单自提交之后**这一声就值钱了：重新解析出来的
     * 文档用的是注入时那份**旧**数据，得把宿主手里最新的灌回去，否则用户会拿着旧值
     * 接着写 —— 那才是真把数据写退回去。（页面上显示的那点旧值要等程序自己重画）
     */
    onHello() {
      options.post({
        __hez: MSG_SYNC,
        values: Object.fromEntries(mirror),
        used,
        total,
      })
    },

    usage,

    dispose() {
      if (disposed) return
      disposed = true
      if (timer !== null) {
        clearTimer(timer)
        timer = null
      }
      /*
       * 卸载时把没落盘的那包尽力发出去。keepalive 的包要小：太大就退回普通 fetch ——
       * 那一发有可能被页面拆掉，但「发一个可能失败的」总比「不发」强。
       */
      const body = buildBody()
      if (body) void options.send(body, { keepalive: JSON.stringify(body).length <= KEEPALIVE_MAX_BYTES })
    },
  }
}

/*
 * 协议里的那几个标签统一从这儿出去：SandboxFrame 只跟这个模块打交道，
 * 不用同时记着「哪个常量在哪边定义」。
 */
export {
  MSG_CLEAR,
  MSG_EXTERNAL,
  MSG_EXTERNAL_RESULT,
  MSG_FLUSH,
  MSG_HELLO,
  MSG_OPS,
  MSG_RESULT,
  MSG_SHARED,
  MSG_SHARED_RESULT,
  MSG_SYNC,
} from './sandbox-store-sdk'

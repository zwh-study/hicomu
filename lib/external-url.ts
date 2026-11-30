// 「准跳的地址长什么样」—— **零依赖，两端共用**（与 lib/program-limits.ts 同一个路子）。
//
// 为什么单独一个文件：宿主那一半在**浏览器**里（app/shell/SandboxFrame.tsx 收到
// MSG_EXTERNAL 时先过一道），服务端那一半在 lib/program-external.ts 的名单旁边。
// 两边**必须同一条判据** —— 各写一份的话，迟早一边放行一边拦，而放行的那个就是洞。
// 而 lib/program-external.ts 读盘（import 了 node:path / node:fs），**客户端引不得**
// （会把 node:fs 拖进浏览器包，见 README「写代码前该知道的」第一条）。所以判据住这儿。

/**
 * 只放行 http / https。
 *
 *   · `javascript:` 是自不待言的 —— 那等于在我们自己的页面上下文里执行代码
 *   · `data:` / `blob:` 能伪装成一个「看着像正常网址」的东西，跳出去之后地址栏里
 *     那一串谁也读不懂 —— 与「让用户看清要去哪再决定」这个前提冲突
 *   · 相对地址、`about:` 之类一律不给：小程序没有「自己的站点」，相对地址没有意义
 *
 * 返回解析好的绝对地址（正常）或 null（不给）。
 */
export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  // 先卡长度：一条荒唐长的 URL 没必要进解析器
  if (s === '' || s.length > 2048) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (u.hostname === '') return null
  return u.toString()
}

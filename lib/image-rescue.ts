// 图片加载失败后的全文档兜底：用 fetch 把字节取回来，换成 blob: 地址喂给同一个 <img>。
//
// ★ 为什么需要（HC 上真出过，查了好几天，见 hez_center c192091）：
// 有些浏览器类工具/壳把站点嵌起来时，会**只拦 `<img>` 那条网络加载路**，fetch、
// SSE、页面本身一概放行。同一个地址：`<img>` 画不出来，fetch 拿到的却是完好字节。
// 界面上看就是「图片加载不出来」，很容易被误判成鉴权或文件坏了。
//
// blob 地址不是网络图片，那类拦截碰不到它。所以只在图片**真的失败之后**才走这一趟；
// 正常环境不裂就不触发，零额外请求。
//
// HiComu 所有图片都是本站的 `/api/avatars|media|dm-media/…`，所以只救同源地址。

/**
 * 每个元素最近一次救过的地址（不是「救过就永远不救」）：头像预览这类同一个 `<img>`
 * 换 `src` 的场景，新地址失败时还得再救一次。
 */
const attempted = new WeakMap<HTMLImageElement, string>()

function rescue(el: HTMLImageElement): void {
  const raw = el.currentSrc || el.src
  // blob:/data: 不是网络图片，失败了也不是这条路能救的
  if (!raw || raw.startsWith('blob:') || raw.startsWith('data:')) return

  let url: URL
  try {
    url = new URL(raw, window.location.href)
  } catch {
    return
  }
  // 只碰本站图片：外链不归我们管，也不该替别人发请求
  if (url.origin !== window.location.origin) return
  // 同一个地址失败过就不再重试，否则会来回转圈
  if (attempted.get(el) === url.href) return
  attempted.set(el, url.href)

  void fetch(url.href, { credentials: 'same-origin' })
    .then(async (res) => {
      if (!res.ok) return null
      const type = res.headers.get('content-type') ?? ''
      // 不是图片（比如被重定向到登录页）就别喂给 <img>
      if (!type.startsWith('image/')) return null
      const blob = await res.blob()
      return blob.size > 0 ? blob : null
    })
    .then((blob) => {
      if (!blob) return
      const objectUrl = URL.createObjectURL(blob)
      // 画出来就把 blob 还回去，别攒着占内存
      el.addEventListener('load', () => URL.revokeObjectURL(objectUrl), { once: true })
      el.src = objectUrl
    })
    .catch(() => {
      /* 取不回来就算了：这张图保持裂着，不打扰用户 */
    })
}

/**
 * 挂上兜底监听；返回卸载函数。
 *
 * 图片的 error 事件**不冒泡**，所以必须用捕获阶段才收得到。
 */
export function installImageRescue(): () => void {
  const onError = (event: Event) => {
    const el = event.target
    if (!(el instanceof HTMLImageElement)) return
    rescue(el)
  }
  document.addEventListener('error', onError, true)
  // 监听装好之前就已经失败的，也得救一次。
  // 内嵌壳里图片失败得非常快，常常早于 React 水合；只等 error 事件会漏掉首屏那几张
  // （实测：聊天里后渲染的图能救回来，头像/社区头像全漏）。
  for (const img of Array.from(document.images)) {
    if (img.complete && img.naturalWidth === 0) rescue(img)
  }
  return () => document.removeEventListener('error', onError, true)
}

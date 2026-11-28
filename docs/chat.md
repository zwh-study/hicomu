# 会话功能：实现模式与踩坑记录

> 这份文档写给"三个月后回来改这块的人"，也写给现在。它记录会话（私聊 + 社区群聊）
> 的实现模型、为什么是这样、以及哪些地方已经踩过坑。
>
> 最后更新：2026-11-28

---

## 代码地图（先看这里）

| 层 | 文件 | 负责什么 |
|---|---|---|
| 页面 | `app/(app)/c/[slug]/chat/page.tsx` | 社区群聊；成员限定，服务端取消息 + 成员显示名 |
| 页面 | `app/(app)/messages/[threadId]/page.tsx` | 私聊；线程必须出现在自己的列表里 |
| 视图 | `components/ChatRoom.tsx` / `components/DMChat.tsx` | 消息列表 + 输入框；3 秒轮询、可见性门控；引用/转发/@/图片 |
| 输入区 | `components/ChatTools.tsx` | 输入框**上方**三颗按钮：表情 / 图片 / 社区插件（插件仍是占位） |
| 表情 | `components/EmojiPicker.tsx` | 向上弹出的浮动卡片，插入到光标处 |
| 图片 | `lib/image-compress.ts` + `components/useChatImageUpload.ts` | 压缩 → 上传 → 待发送缩略图；上限 9 张 |
| 媒体规则 | `lib/media-url.ts` | 客户端/服务端共用的 URL 校验与 `MAX_CHAT_IMAGES` |
| 新建私聊 | `components/NewDMForm.tsx` / `NewDMButton.tsx` | 自绘联系人列表（头像 + 显示名 + @username + 搜索），不要求第一句话 |
| 位置 | `lib/chat-position.ts` | 纯逻辑：进入落点、上下未读计数、小条判据；有单测（`tests/chat-position.test.ts`） |
| 位置 | `components/useChatPosition.ts` | 滚动、锚点、标记、小条状态；调用上面的纯逻辑 |
| 小条 | `components/JumpBar.tsx` | 只负责渲染上下小条（`@你` 标签不再重复加前缀） |
| 服务端 | `lib/chat.ts` | 群聊消息 JSONL + 每社区一份 `readAt`；未读数由时间戳推导 |
| 服务端 | `lib/dm.ts` | 私聊线程索引，`readAt` 存在每个线程上 |
| 服务端 | `lib/inbox.ts` | 统一会话列表，`dm:<id>` / `group:<id>` 共用一套 id 空间 |
| API | `app/api/communities/[id]/chat/route.ts` | GET 消息/未读、POST 发送、PATCH 标记 |
| API | `app/api/dm/[threadId]/route.ts` | 同上，私聊版 |
| API | `app/api/dm/create/route.ts` | 无首句建私聊（`POST /api/dm` 只管发送） |
| API | `app/api/dm-media/[threadId]/route.ts` | 私聊图片上传（仅两个参与者） |
| API | `app/api/dm-media/[threadId]/[file]/route.ts` | 私聊图片读取（非参与者 404） |
| 服务端 | `lib/media.ts` | 社区/线程两套媒体目录、配额、嗅探与读取 |
| 实时 | `app/api/inbox/stream/route.ts` + `components/useInboxStream.ts` | SSE 全量快照，客户端整体替换，不做合并 |
| 横幅 | `components/MessageBanner.tsx` | 非消息页的顶部横幅；首帧只建基线 |

> `readAt` 现在由服务端页面作为 `initialReadAt` 传给客户端（群聊走
> `chatReadAt()`，私聊读 `thread.readAt`）。这是 B2 的修法，也是整套位置逻辑的基线。

---

## 一、数据模型

### 消息

```ts
DMMessage {
  id, from, body, ts,
  quote?:   { id, author, excerpt },   // 引用快照，不是指针
  forward?: { from },                  // 转发来源
  mentions?: string[]                  // @ 的 username（身份，不是显示名）
}
```

三条规矩：

1. **`from` / `mentions` 存的是 username，是身份**。显示名会改、会重名，不能拿来做匹配。
   界面上要显示名时，用 `lib/mentions-display.ts` 在渲染层替换，正文里仍是 `@username`。
2. **引用是快照**（`quote` 存副本）。原消息被删、作者退群之后，引用还要能读。
3. **转发只带文字**。带图转发会在磁盘上再存一份，HC 就是这么在 6 分钟里把库推到 85MB 的。

### 已读标记

```
社区群聊：data/spaces/<id>/chat.jsonl.read.json      → { readAt: { <username>: <ts> } }
私聊    ：dm-index.json 里每个 thread 的 readAt        → { <username>: <ts> }
```

**用时间戳，不用计数器。** 计数器要在读、删、免打扰、退群每条路径上都减一次，
漏一条就永久错；时间戳不会漂。

---

## 二、位置与未读的处理模型

这块是本功能最容易做错的地方，HiComu 已经推翻重做过一次。

### 状态量

- `readAt`：我读到哪条消息（时间戳）。
- **未读** = `ts > readAt` 且 `from !== 我` 的消息。
- **阅读锚点**（客户端）：我当前"算作看过"到哪条（message id）。

### 进入会话

1. 只看别人发的消息。
2. 取**最早一条未读**作为落点；如果未读区间里有 **@ 我的**，优先落在最早那条 @。
3. **只做一次标记**，标到落点那一条。不是每读一条标一次。
4. 滚动到落点。

> 关键：不要默认滚到底。用户从外面看到"N 条未读"，点进来是想从**第一次没看的地方**读起。

### 阅读中来了新消息

- **不许把视图拽到底部**。用户正在往上翻历史，被拽走是很糟的体验。
- 在**输入框上方**显示一个小条：`↓ N 条新消息`（它是输入区的流式布局，
  不再绝对定位压在发送按钮上）。
- 如果下方的新消息里有 @ 我的：显示 `@你 · 下方 N 条新消息`，点它**先跳到那条 @**。
- 用户自己**划到底部**时，小条要自己消失（已修，见 §5 B1）。

### 点击小条

- 跳到目标消息（有 @ 先跳 @）。
- **一次性标记**到那一条。
- 跳完之后小条要消失 —— 如果还显示 `N-1`，说明标记点算错了（已修，见 §5 B4）。

### 自己发消息

- 发完**必须自动回到最底部**，并清掉小条。
- 理由：发送动作本身意味着"我要在这个位置继续对话"。留在半空中没有道理。
  （已修，见 §5 B5。）

### 离开会话

- 把**实际看过的位置**标记为已读，外面列表的红点才会消。
- 用 `keepalive: true` 的 fetch，并同时监听 `pagehide` + `visibilitychange`：
  **普通的 fetch 会被页面跳转取消**，这是 HiComu 里"退群后红点不消"的真正原因。

---

## 三、HC 的实现经验（可直接借鉴的部分）

### 1. 距离底部的判定

HC 用 `distanceToBottom = scrollHeight - scrollTop - clientHeight`，
**小于 `NEAR_BOTTOM_PX`（约 40–60px）才算"在底部"**，不是精确等于 0。
橡皮筋回弹、亚像素滚动都会让"等于 0"永远不成立。

### 2. 往前插历史时要补 scrollTop

加载更早的消息会让 `scrollHeight` 变大、内容整体下移。
HC 的做法是记下插入前后的 `scrollHeight` 差值，再 `scrollTop += delta`，
否则一加载历史就被弹到底。

### 3. 滚动位置活过组件卸载

HC 的视图是互斥渲染，进详情就卸载列表。
它用模块级 `Map`（`lib/list-scroll.ts`）保存每个列表的 `scrollTop`，
**存内存不落盘**：刷新就该从顶上重新看。

### 4. SSE 要发心跳

`lib/sse-heartbeat.ts`：每 20 秒发一行 SSE 注释（`: ping`）。
链路上任何一跳（网关、NAT、反代）对空闲连接有 30–120 秒超时，
不发心跳就会不停断连重连，界面永远显示"连接中"。

### 5. 头像/名字的统一基线

头像是「自选色 → username 散列」，文字是显示名。
这条在 HC 里是硬规矩（`identity-and-input-baseline`），HiComu 里对应的实现是
内核投影直接给 `authorName`，UI 不自己查用户。

---

## 四、HiComu 踩过的坑

按发生顺序，每条都花过时间：

| # | 现象 | 根因 | 修法 |
|---|---|---|---|
| 1 | 引用/转发按钮看不见 | 放在 `:hover` 才显示的行里，手机上根本没有 hover | 长按/右键弹出菜单，锚定在指针位置 |
| 2 | 菜单弹在固定位置 | `position:absolute; top:44px` 写死 | 改成 `position:fixed` + 指针坐标 + 视口边界翻转 |
| 3 | 返回永远回到写死的页面 | `<Link href="/messages">` | 记录站内导航深度（sessionStorage），深度 >1 用 `router.back()` |
| 4 | 导航深度算多了 | 在页面**渲染时**自增；Next 预取相邻路由也触发渲染 | 改成**点击事件**里自增（捕获阶段监听器），不在渲染时动 |
| 5 | 社区首页整个渲染失败 | 给服务端组件传了 `onClick`，Next 直接拒绝渲染 | 服务端组件内不放事件；需要交互就拆客户端组件 |
| 6 | 退群后红点不消 | ① 标记用"当前时间"而非消息位置；② 页面跳转取消了未完成的 fetch | 按消息 id 标记 + `keepalive` + `pagehide` |
| 7 | 红点总数和列表对不上 | 未读数用计数器维护，路径漏减 | 全部改成"时间戳推导"，不再存计数 |
| 8 | 顶部横幅把历史未读当新消息弹 | 首帧就把 `lastAt` 当作基线 | 第一次快照只建基线，不弹 |
| 9 | 横幅在消息页也弹 | 没有页面判定 | 消息页本身就是实时列表，明确排除 |
| 10 | 会话内被自己的消息触发横幅 | 只判了"不是我的"，没判"不是当前会话" | 从路径解析当前 threadId / slug 排除 |
| 11 | 输入框不能换行 | 用了 `<input>` | 换 `<textarea>`，Enter 发送 / Shift+Enter 换行，`isComposing` 保护中文输入法 |
| 12 | 输入框不随内容长高 | 只写了 `field-sizing: content`，浏览器不支持 | JS 兜底：`height='auto'` → `scrollHeight` |
| 13 | @ 候选里有自己 | 没过滤 | 过滤 currentUser |
| 14 | 全站显示 username | 各处自己查用户或直接用 id | 内核投影统一给 `authorName`（匿名时同作者一起抹除） |

---

## 五、位置与未读的五个 bug（2026-11-28 修复）

按用户反馈顺序。共同根因：小条完全由「锚点之后还有没有别人的消息」推导 ——
它不感知滚动位置、不感知 `readAt`，也不区分「跳过去了」和「读完了」。
修复落在 `lib/chat-position.ts`（纯逻辑，有单测）+ `components/useChatPosition.ts`。

### B1. 自己划到最下方，下方小条不消失

**修法**：监听 `scroll`，`distanceToBottom <= NEAR_BOTTOM_PX`（48px）时把锚点推到
最后一条、`readAt` 推到它的 ts、清掉 dismissal，并补一次标记。判据不是"等于 0"。

### B2. 进入会话无法正确显示"上方有多少条未读"

**修法**：服务端页面把 `readAt` 作为 `initialReadAt` 传下来（群聊 `chatReadAt()`，
私聊 `thread.readAt`）。落点 = 最早未读；未读区间里有 @ 则取最早那条 @。
上方/下方未读都按 `ts > readAt && from !== 我` 分别计算。
锚点下移时用 `seenIds` 扣掉已经看过的消息 —— 跳过去的没读消息仍留在上方计数里，
但旧锚点自己不会变成"上方未读"。

### B3. 跳转位置有偏差

**修法**：不再用 `scrollIntoView`（它会滚动所有祖先，包括 document）。
改成用目标元素与列表容器的 `getBoundingClientRect` 差值算 `scrollTop`，
夹到 `[0, scrollHeight - clientHeight]`；落点用双 `requestAnimationFrame` 等布局稳定。

### B4. 点击"下方 N 条"后，N-1 仍然显示

**修法**：点击时记下当时最新一条消息（`dismissedThrough`）。它之前的所有消息
不再出现在下方小条里，只有点击之后新到的才会重新出现。
小条状态完全由位置推导，不需要"清一次"这种会被轮询覆盖的写法。

### B5. 自己发消息后没有跳回底部

**修法**：发送成功、拿到服务端最新列表后调用 `goToBottom(fresh)`：锚点到最后一条、
`readAt` 推到它的 ts、清 dismissal、滚到底。与"别人发消息不拽底"分开判断，
只有发送/手动触底/点击小条会改 `scrollTop`。

**回归**：`tests/chat-position.test.ts` 覆盖落点与上下计数；生产构建下用 CDP
实测了进入落点、上下小条、点击消失、触底清除、新消息不拽底、发送回底。

---

## 六、改这块之前请先确认

1. **四类消息推送的边界**：顶部横幅（全局）/ 消息页（SSE 列表）/ 会话内小条 / 底部小条，
   它们各自负责什么，别互相重复。当前约定：
   - 顶部横幅：只在**非消息页**、且**不是当前会话**、且**未免打扰**时弹
   - 消息页：SSE 全量快照，红点与时间实时更新
   - 会话内：只显示与本会话有关的位置提示
2. **一条消息最多触发一次标记**。任何"逐条确认"的设计都会让用户烦。
3. **滚动是用户的所有权**。除了"自己发消息"和"主动点跳转"，任何代码都不该改 `scrollTop`。
4. **时间戳只前进，不后退**。标记点用 `Math.max(旧值, 新值)`，
   否则往前翻历史会把已经看过的消息重新标成未读。

---

## 七、新建私聊、置顶与输入区（2026-11-28）

- **新建私聊不要求第一句话**：`POST /api/dm/create` → `openDM()`（幂等，已有线程原样返回）。
  空线程立刻出现在消息列表，预览是"还没有消息"；客户端建完直接 `router.push` 进会话。
  发送接口 `POST /api/dm` 仍然拒绝空正文（`empty_message`），两条语义分开。
- **选联系人不用原生 `<select>`**：`NewDMForm` 自己画行（头像 + 显示名 + @username，
  可按名字/用户名搜索），和 HC 的找用户面板同构。原生下拉在不同系统长得不一样，
  也放不下头像。
- **置顶标记是黄三角**：`.hc-inbox-pin` 绝对定位在行右上角（`pointer-events:none`），
  不是 📌。emoji 在不同系统长得不一样，还会挤进标题文字；角标与 HC 同一套语言。
- **置顶/取消置顶必须即时生效**：`useInboxStream` 暴露 `toggleLocal`，点击时先本地
  翻转并重排，再 `POST /api/chat-prefs`；失败才翻回来。**不要在这里 `router.refresh()`** ——
  它会重跑整个 `listInbox`（每个群聊都要读整份 JSONL），实测慢到像没反应。
  SSE 快照仍是权威，下一轮 3 秒内会校正。
- **群聊页标题显示 `# 社区名`**：群聊没有独立名字，它就是社区内置的房间；`#` 与消息
  列表里的群聊行同一套符号，不再写泛泛的"群聊"。
- **输入区上方不画分隔线**：`.hc-chat-composer` 没有 `border-top`，消息区和输入框
  靠底色/间距分开。
- **输入框上方三颗按钮**：表情 / 图片已接通，社区插件仍是占位。三颗按钮和输入框
  是一体的一组（不要塞到输入框下面去，用户 2026-11-28 说那样"有点割裂"）。
  图片链路见 §八。

---

## 八、表情与图片（2026-11-28）

- **表情**：`EmojiPicker` 是 HC 风格的**浮动卡片**，从输入区**向上**弹出，盖在消息流
  上方而不是把输入框顶下去；点表情插入到**光标处**，不是一律追加到末尾。
  卡片固定 8 列 × 34px 单元格、左对齐、2px 间隙（不按 `1fr` 拉伸填满宽度；
  用户 2026-11-28：间隔小一点、不要为了填满而填满）；底部分类条单独一条浅底。
  点卡片外或再点表情按钮关闭。
- **图片链路**：选文件 → `lib/image-compress.ts` 压缩 → 上传 → 显示待发送缩略图。
  - 预算：≤640KB 原样直通；大图先缩长边（上限 2560，先缩尺寸后降画质，最低 q0.6），
    目标约 1MB；GIF 原样上传（canvas 重编码会丢动画）。
  - 群聊上传到 `/api/communities/<id>/media`，消息里存 `/api/media/<社区>/<文件>`；
    私聊上传到 `/api/dm-media/<线程>`，存 `/api/dm-media/<线程>/<文件>`。
  - 私聊媒体目录按线程隔离（每线程 200MB 配额），读取路由只认两个参与者，
    非参与者一律 404。
- **数量限制**：一条消息最多 `MAX_CHAT_IMAGES = 9` 张（`lib/media-url.ts`，客户端与
  服务端同一常量）。选超过的只收前 9 张并提示；服务端还会再拒一次。
- **服务端校验**：消息里的每个 URL 必须命中**本社区/本线程**的媒体路由（UUID/线程 id +
  `png|jpg|webp|gif`），否则 `invalid_media`。这挡住伪造外链和别的会话的图片。
  单张服务端上限 6MB（`lib/media.ts`），客户端压缩后的产物远低于它。
- **消息形态**：`DMMessage.media?: string[]`。允许**图片-only**（正文为空，但 media 非空）；
  列表预览显示 `[图片]`；引用显示 `[图片]`；转发只带文字，所以图片-only 的菜单里
  没有「转发」。
- **已知取舍**：上传后又被移除/没用上的文件不会立刻删除，会占社区/线程配额。
  要回收得先确认没有消息引用它，属于后续清理任务。

---

## 九、历史分页：滚到顶部加载更早消息（2026-11-28）

- **首屏只取最新 100 条**：群聊 `listChatMessagesPage`、私聊 `listDMMessagesPage`
  都返回 `{ messages, hasMore }`；页面把 `hasMore` 作为 `initialHasMore` 传下去。
- **加载更早**：`<message>?before=<当前最旧一条的 id>&limit=100` 返回更早一页。
  客户端在 `scrollTop <= 40` 时请求；`loadingEarlierRef` 去重，避免滚动事件连发。
- **入口跳转不要用平滑滚动**：`useChatPosition` 的进入落点用 `behavior:'auto'`。
  从顶部平滑滚到未读位置会经过「顶部区域」，把加载更早误触发；再配一个 800ms
  的静置窗口（`earlierReadyAt`），入口阶段的滚动不请求历史。
- **前插要补 `scrollTop`**：插入前一页前记 `scrollHeight`，`useLayoutEffect` 里
  `scrollTop += (新高度 - 旧高度)`，否则读者眼前的内容会整体下滑一页（HC 的老经验）。
- **轮询只能合并，不能替换**：3 秒轮询拿到的只是最新 100 条；直接 `setMessages(next)`
  会把刚加载的历史页丢掉。统一走 `mergeMessagePages(current, incoming)`：
  按 id 去重、按 ts 排序，新数据覆盖同 id 旧值。
- 回归：`tests/chat.test.ts` / `tests/dm.test.ts` 的分页用例、
  `tests/chat-position.test.ts` 的 merge 用例；生产构建下用 CDP 实测了
  100 → 115（群聊）与 100 → 111（私聊）的加载、滚动位置保持、轮询后历史不丢、
  无更多时不重复请求。

---

## 十、插件卡片（设定，未实现）

- 「社区插件」按钮的方向是发**本社区插件内容的引用卡片**：小程序引用 / 问答引用 /
  动态流引用 / 接龙卡片。完整设定见 [`docs/customization.md`](customization.md)。
- 三条必须先定下的规矩：
  1. **只认本社区**：和媒体 URL 一样按 `spaceId` 圈定，跨社区引用拒绝。
  2. **快照 + 指针**：消息里存 `{ pluginId, contentId, snapshot }`，渲染不再请求；
     原内容被隐藏/删除 → 卡片显示「内容不可见」，不泄露正文。
  3. **不跑插件代码**：卡片是内核渲染的受控类型；小程序只放入口，不在聊天里嵌 iframe。
- 卡片就是普通消息，计入未读；卡片内容更新不额外发消息。零额外请求的红线不变。

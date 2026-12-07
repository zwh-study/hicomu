# HiComu 全面插件化、AI 工坊与 MCP 构建平台设计

> 状态：Phase A（A1–A5）及全局沉浸体验、探索空间插件化、公共插件库（`/plugins`）已全部落地并上线；Phase B / Phase C 备忘路线图保留于第 6 节。
> 更新时间：2026-12-07
> 约束前提：**线上已有真实用户**，所有演进必须采用**渐进统一、向后兼容**策略，不破坏现有 `data/` 结构、不中断现有博客/问答/群聊/私聊服务。

---

## 1. 核心愿景与架构原则

HiComu 的长期形态是 **「微内核 + 万物插件化 + AI 原生构建」的个人与社区空间操作系统**：

1. **万物皆插件（渐进统一）**
   - 内核（Kernel）只负责六项原子能力：身份（Identity）、空间容器（Space）、关系（成员/私友）、统一数据引擎（Content / Message / Media / KV）、权限与治理（Capabilities & Governance）、壳体与槽位调度（Shell & Zones）。
   - 博客（`blog`）、问答（`qa`）、群聊（`chat`）、动态（`feed`）、小程序（`programs`）以及所有用户/AI 构建的扩展，在概念、槽位、配置与数据契约上统一用「插件」解释。现有官方功能以 **Builtin（内置插件）** 稳定运行，逐步开放统一数据接口，允许第三方插件扩展乃至替代其呈现层。
2. **归属自治（家归个人，社区归共治）**
   - **家（`kind: 'home'`）** 是用户的个人财产与地盘：主人对其外观、交互、背景、彩蛋、外链嵌入拥有完全决定权，**免全站审核，即改即生效**。
   - **社区（`kind: 'community'`）** 由创建者、管理员与贡献者（`owner / admin / builder`）共同决定：社区内部开发与部署插件由社区自治，不卡全站管理员审批；**全站管理员审核仅保留给「上架全站公共插件库」**。
3. **三条无缝互通的构建路径**
   - **AI 极简模式（站内）**：类 Antigravity 体验——极简对话 + 真·可交互实时沙箱，告诉 AI 想要什么即刻生成与迭代，报错可自动回传修复。
   - **无 AI 双模式（站内）**：
     - **普通模式**：零代码门槛，由插件 `configSchema` 自动生成可视化调控面板，并深度融合现有布局工作室（`PortalLayoutStudio`）。
     - **专家模式**：源码（HTML/CSS/JS）、`manifest`、`configSchema`、权限清单、存储检视器、RPC 与控制台日志全参数可控。
   - **MCP 外部 AI 构建通道（站外）**：开放 PAT 鉴权的 Authoring API 与原生 **MCP Server**，支持在 Antigravity / Claude Code / Cursor 等外部 AI 客户端中直接设计、编写、热预览并部署插件到自己的家或社区。
4. **无限制个性化 + 不可逾越的安全底线**
   - 沙箱底线永不妥协：不透明源 `iframe`（永不加 `allow-same-origin`），绝不泄露登录 Cookie 与未授权跨空间数据。
   - **逃生舱（Safe Mode）**：壳体保留插件永远无法遮挡的 `?safe=1` 安全模式（回滚坏插件）与访客「纯净/轻量视图」开关（一键关闭重特效/外链，兼顾主人创作自由与访客阅读体验）。

---

## 2. 与现有布局工作室（`PortalLayoutStudio`）的融合设计

现状审查（[components/PortalLayoutStudio.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/PortalLayoutStudio.tsx)、[components/SpaceAppearance.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/SpaceAppearance.tsx)、[lib/plugin-catalog.ts](file:///Users/harveyzheng/stuff/hez/hicomu/lib/plugin-catalog.ts)）：
- 社区（`/c/<slug>/settings/layout`）、家（`/h/<slug>/settings/layout`）与探索（`/explore/settings/layout`）已经共享了一套所见即所得的画布编辑器（实时模块渲染、拖拽排序、悬浮插件面板、自动保存）。
- 当前的四个结构性瓶颈：
  1. 块级「设置」表单全部按 `mode` 硬编码在 1100 行的 `PortalLayoutStudio.tsx` 中，第三方插件无法拥有自己的零代码设置面板；
  2. `HOME_PLUGIN_IDS` 白名单写死了 5 个官方插件，禁止家安装自定义插件；且社区自定义插件在主页上只能作为 `entry` 跳转卡片，不能直接内嵌交互；
  3. 仅覆盖「主页模块流（`portal.modules`）」，尚未覆盖「背景层」「浮层/彩蛋层」「深度皮肤」；
  4. `CommunityLayoutPage` 目前仅放行 `owner / admin`，尚未向 `builder` 开放协作构建能力。

**升级方向：将布局工作室平滑演进为统一的空间工作室，而非另造孤立后台**：
- **画布分区**：在现有「主页模块流」画布之上，扩展空间级分层面板：**主页模块（Modules） / 背景层（Backdrop） / 浮层与彩蛋（Overlay） / 皮肤样式（Skin）**。
- **悬浮插件面板升级**：除现有官方模块外，展示「我的/本空间自定义插件」，并在顶部提供一键 **「+ AI 创作插件」** 入口。
- **块级三态调控**：点击任意模块的「设置」，顶部可切换：
  - **普通模式**：自动按 `configSchema` 渲染表单（官方块平滑迁移或保留兼容渲染，第三方/AI 插件自动获得零代码面板）；
  - **AI 调整**：针对当前模块/插件直接输入自然语言修改需求；
  - **专家模式**：一键跳入/展开源码、manifest 与存储调试。
- **协作权限对齐**：社区内 `builder` 可创建、编辑与预览社区草稿插件；部署到正式社区布局由 `owner / admin`（或社区设置中开启允许 `builder` 直接发布）控制。

---

## 3. 插件架构模型 v2（向后兼容现有数据）

### 3.1 作用域与归属（`PluginScope` & `PluginVisibility`）

现有 `CommunityPluginRecord` 扩展为统一的 `PluginRecord`（存量 `cp-*` 记录缺省字段按 `scope: 'community'`、`visibility: 'site'` 无缝兼容）：

```ts
export type PluginScope = 'home' | 'community' | 'personal' | 'both'

/** 插件草稿/发布层级，决定审核要求 */
export type PluginPublishTier =
  | 'private'    // 仅作者可见（个人家自用 / 调试草稿）— 免审核，即时生效
  | 'space'      // 归属某个家或社区 — 家归主人免审；社区由 owner/admin/builder 自治
  | 'site'       // 全站公共插件库 — 需站点管理员审核上架
```

- **版本快照与回滚**：每次保存草稿或发布版本自动保留最近 N 份快照（如 20 份），支持在工坊、安全模式或 MCP 中一键回滚。

### 3.2 全域槽位体系（Zones / Surfaces）

| 槽位 `surface.type` | 阶段 | 作用与典型场景 |
|---|---|---|
| `home-widget` | **Phase A** | 嵌入家/社区主页模块流的真交互小部件（`PortalModuleMode` 新增 `'widget'`）；支持自动上报高度或固定高度，实时同步主题 Token |
| `space-backdrop` | **Phase A** | 空间底层全屏背景层（自定义图片、动态 CSS、**Three.js / WebGL** 交互背景），支持控制 `pointerEvents`（纯视觉或可交互）与层级 |
| `space-overlay` | **Phase A** | 空间悬浮挂件与**彩蛋层**（支持触发条件：`always` 常驻 / `hotkey` 快捷键如 Konami Code / `button` 角落触发器，适合**马里奥游戏彩蛋**、音乐悬浮窗） |
| `theme-skin` | **Phase A** | 深度主题皮肤包：扩展 `--hc-*` 变量集（背景图/渐变、表面透明度与毛玻璃 `backdrop-filter`、字体族、边框、阴影、圆角等） |
| `page` / `nav` | **Phase A** | 独立全页应用：同步支持社区 `/c/<slug>/p/<pluginId>` 与家 `/h/<slug>/p/<pluginId>` |
| `shell-tab` | **Phase B** | 顶级导航扩展：在「社区 / 消息 / 探索 / 我的」之外挂载全新一级板块 |
| `shell-dock` | **Phase B** | 个人全局外壳挂件（跨页面切换不断线，如全局网易云播放器、番茄钟、快捷工具栏） |
| `chat-tool` / `chat-card` | **Phase B** | 群聊输入框扩展工具与受控卡片消息（接龙、投票、小程序/问答引用卡片） |
| `content-addon` | **Phase B** | 博客/问答详情页底部或侧栏扩展区（打赏、目录增强、关联推荐、AI 摘要） |

### 3.3 配置契约（`configSchema` — 普通模式引擎）

所有插件（含 AI 生成插件）均可在 `manifest.configSchema` 中声明结构化参数，宿主据此自动生成**普通模式**表单，并将当前实例值通过 `hic.config.get()` 与 `hic.config.onChange(cb)` 实时推给插件：

```ts
export type ConfigFieldType =
  | 'string'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'color'
  | 'select'
  | 'image'     // 对接当前空间媒体上传
  | 'audio'     // 对接当前空间音频上传
  | 'url'       // 外链地址（配合 embedDomains 校验）

export interface ConfigFieldSchema {
  type: ConfigFieldType
  label: string
  description?: string
  default?: unknown
  min?: number
  max?: number
  step?: number
  options?: Array<{ label: string; value: string }>
  group?: string // 普通模式分组折叠
}
```

> 关键体验：AI 生成插件时，Prompt 强制要求 AI 把用户未来可能想微调的文案、颜色、速度、音乐链接、背景图、开关等抽成 `configSchema`。这样**AI 一次造好，普通用户以后无需再调 AI 也能在普通模式里随手改**。

### 3.4 沙箱运行时升级（安全解锁 Three.js 与音乐 iframe）

基于现有 [lib/plugin-runtime.ts](file:///Users/harveyzheng/stuff/hez/hicomu/lib/plugin-runtime.ts) 的 `opaque-origin iframe` + `postMessage` RPC 架构做以下关键升级：

1. **本地静态运行时库托管（`public/plugin-libs/`）**
   - 插件 manifest 支持声明 `libs?: PluginLibId[]`（首期预置如 `three`、后续按需扩充 `chart`、`confetti`、`markdown` 等精简稳定版，随仓库或构建放置在本地 `public/plugin-libs/`，零外网 CDN 依赖、国内与内网秒开）。
   - 宿主构建 `srcdoc` 时读取本地库清单并以受控方式注入（保持零外网请求、不扩大用户单文件源码限制，同时将单文件源码上限适度提升至 1MB 供复杂游戏/资源内联）。
2. **受控外链嵌入（`embedDomains`）**
   - 针对音乐网站 iframe（网易云 `music.163.com`、B站 `player.bilibili.com`、Spotify `open.spotify.com`、QQ 音乐等）及其他嵌入需求：
   - 插件在 manifest 声明 `embedDomains: string[]`。
   - **默认白名单**（常见音乐/媒体播放器域名）可直接启用；**自定义域名**在家中由主人点击确认放行、在社区由 `owner/admin` 确认放行。
   - 运行时仅将已放行域名写入该插件 `srcdoc` CSP 的 `frame-src`，其余网络能力（`connect-src 'none'`）依然默认封死；同时访客纯净模式可一键拦截所有外链嵌入。
3. **主题 Token 透传桥（Theme Bridge）**
   - 宿主自动把当前空间与用户的全部 `--hc-*` CSS 变量、明暗模式（`light / dark`）注入 `srcdoc` 并在切换主题时通过 `postMessage` 实时同步。
   - 插件内置基础样式变量即可与原生界面浑然一体，同时允许通过 `theme-skin` 或全屏背景自由突破常规视觉。
4. **自适应高度与生命周期协议**
   - `home-widget` 沙箱内置轻量 `ResizeObserver` 桥接，自动向宿主上报内容高度（带上下限防抖，杜绝双滚动条）。
   - 捕获 iframe 内未捕获异常（`window.onerror` / `unhandledrejection`）并上报宿主：生产态降级为不拖垮壳体的错误卡片；工坊态直接推送给控制台和「AI 一键修复」。
5. **逃生舱（Safe Mode）**
   - 任何页面带 `?safe=1`（或点击顶栏/设置里的「安全模式」开关），跳过所有非核心 `space-backdrop` / `space-overlay` / `home-widget` / `theme-skin` 渲染，确保无论插件写得多极端，主人与管理员永远能进页面禁用或回滚。
   - 访客访问他人空间时，若该空间包含重特效背景/浮层/外链嵌入，在角落提供轻量「纯净视图」切换（偏好记入 `localStorage`）。

---

## 4. 站内 AI 插件工坊设计（三态融合）

### 4.1 交互形态：极简 AI + 普通/专家双模式

工坊既可以作为独立全屏工作台（`/studio` 或 `/c|h/<slug>/settings/layout` 内直接唤起），也可以针对某个已有插件/模块就地打开：

1. **AI 极简模式（默认主体验，类 Antigravity）**
   - **极简布局**：一侧是清爽的对话输入与修改记录，一侧是**真·可交互的实时预览画布**（可切换桌面/手机视口、切目标槽位形态：`home-widget` / `space-backdrop` / `space-overlay` / `page`）。
   - **真沙箱草稿态**：彻底解决现有预览 `allowApi={false}` 无法运行交互逻辑的问题——工坊预览接入**隔离的草稿 KV 存储** + 当前空间的只读上下文（`space.get` / `me.get` / `config.get`），支持直接在预览里点击试玩、测数据、测彩蛋触发。
   - **自愈闭环**：预览捕获到 JS 运行报错或布局异常时，提示「一键交给 AI 修复」，把错误堆栈和当前代码上下文自动回喂给 AI。
   - **结构化输出协议**：要求 AI 返回结构化补丁/完整包（`manifest`、`configSchema`、`code`、`summary`），支持每轮自动保存草稿快照、一键「撤销到上一版」、一键「装到我的家 / 应用到本社区」。
2. **无 AI · 普通模式（零基础）**
   - 隐藏代码与 JSON，展示由 `configSchema` 渲染的控件面板 + 槽位选择 + 尺寸/触发方式 + 主题微调，右侧实时预览生效。
3. **无 AI · 专家模式（全参数可控）**
   - 源码编辑（HTML/CSS/JS）、`manifest.json`、`configSchema` 编辑、权限与外链域名开关、内置库勾选。
   - 内置**调试抽屉**：实时查看/编辑草稿 KV 存储、查看 `postMessage` RPC 请求与返回值、查看控制台日志与报错。

### 4.2 AI 模型接入与预设策略

- **协议层**：后端提供统一的 AI 代理流式接口 `POST /api/studio/ai/generate`（服务端转发，解决浏览器 CORS 问题，支持 SSE 流式输出）。
- **Key 存储策略**：
  - **用户自带 Key（BYOK）**：仅保存在用户浏览器 `localStorage`（按提供商分组保存），调用时随 HTTPS/请求头传入后端代理转发，**绝不落盘服务器硬盘，也不记录任何日志**。
  - **站点默认模型（可选）**：站点管理员可在服务端环境变量或站点配置中配置默认模型池与限流额度，让未配置 Key 的普通用户也能开箱体验。
- **内置常见模型预设（开箱即选，支持自定义 Base URL 与模型 ID）**：

| 分类 | 预设提供商 | 协议类型 | 代表预设模型（可自由覆盖） |
|---|---|---|---|
| **闭源 · 国际** | OpenAI | OpenAI Compatible | `gpt-4.1`, `gpt-4o`, `o4-mini` |
| **闭源 · 国际** | Anthropic (Claude) | Anthropic Native | `claude-sonnet-4-5`, `claude-opus-4-5`, `claude-haiku-4-5` |
| **闭源 · 国际** | Google Gemini | Gemini Native / OpenAI Compat | `gemini-2.5-pro`, `gemini-2.5-flash` |
| **闭源 · 国内** | DeepSeek | OpenAI Compatible | `deepseek-chat`, `deepseek-reasoner` |
| **闭源 · 国内** | 通义千问 (DashScope) | OpenAI Compatible | `qwen-max`, `qwen-plus`, `qwen-coder-plus` |
| **闭源 · 国内** | 智谱 GLM | OpenAI Compatible | `glm-4-plus`, `glm-4-air` |
| **闭源 · 国内** | Kimi (Moonshot) | OpenAI Compatible | `moonshot-v1-auto`, `kimi-latest` |
| **聚合路由** | OpenRouter / 硅基流动 (SiliconFlow) | OpenAI Compatible | 热门闭源与开源模型聚合 |
| **开源 / 本地** | Ollama | OpenAI Compatible (`http://localhost:11434/v1`) | `qwen2.5-coder:32b`, `deepseek-r1:32b`, `llama3.3` |
| **开源 / 本地** | vLLM / LM Studio / 自定义兼容端点 | OpenAI Compatible | 用户自定义 `baseUrl` + `model` |

---

## 5. 外部 AI 构建通道：Authoring API + MCP Server

为了让用户直接使用外部最强 AI（Antigravity、Claude Code、Cursor 等）构建复杂插件（如 Three.js 场景、马里奥游戏、定制组件），设计双层开放通道：

### 5.1 个人访问令牌（PAT）与 Authoring REST API
- 用户在「我的 → 设置 → 开发者令牌」生成/吊销 **PAT**（服务端仅存 SHA-256 哈希，支持设置范围如 `plugins:write`、`spaces:read`、`spaces:deploy` 与过期时间）。
- 所有 Authoring API 严格复用网页端权限模型：**只能操作自己的家，以及自己担任 `owner / admin / builder` 的社区**。
- 核心端点（`/api/authoring/*`）：
  - `GET /api/authoring/sdk` — 返回当前站点的 SDK 契约、槽位规范、主题 Token、可用本地 `libs` 列表与示例模板；
  - `GET /api/authoring/spaces` — 列出当前用户有权构建的空间（家 + 社区）及其当前布局/已安装插件；
  - `GET /api/authoring/plugins` / `GET /api/authoring/plugins/[id]` — 列出或读取插件源码、manifest、configSchema 与历史版本；
  - `POST /api/authoring/plugins` / `PUT /api/authoring/plugins/[id]` — 创建或更新插件（自动校验大小、manifest、权限、生成新快照，返回预览 URL）；
  - `POST /api/authoring/spaces/[spaceId]/deploy` — 一键安装/更新插件到指定空间与具体槽位（如 `home-widget` / `space-backdrop` / `space-overlay` / `theme-skin`），支持携带初始 `config`；
  - `POST /api/authoring/plugins/[id]/rollback` — 回滚到指定版本快照。

### 5.2 原生 MCP Server（零重依赖）
在仓库中提供轻量级 MCP Server（例如 `scripts/mcp-server.mjs`，仅使用 Node.js 22 原生能力实现标准 JSON-RPC stdio MCP 协议，无需引入臃肿依赖），配置环境变量 `HICOMU_BASE_URL` 与 `HICOMU_TOKEN` 即可挂入 Antigravity 等客户端：

- **Tools**：
  - `hicomu_get_sdk_guide`：让外部 AI 写代码前自动对齐 HiComu SDK、CSS Token、本地库（如 `three`）与 `configSchema` 规范；
  - `hicomu_list_spaces`：发现用户的家与可协作社区；
  - `hicomu_list_plugins` / `hicomu_get_plugin`：读取现有插件以供迭代修改；
  - `hicomu_upsert_plugin`：创建或热更新插件源码、manifest 与 `configSchema`；
  - `hicomu_deploy_plugin`：将插件直接挂载到家/社区的指定区域（并支持同步更新布局配置）；
  - `hicomu_rollback_plugin`：一键撤回有问题的改动。
- **Resources**（可选暴露）：`hicomu://sdk/reference`、`hicomu://spaces` 方便客户端直接引用上下文。

---

## 6. 未来路线图备忘（Phase B & Phase C，防遗忘清单）

以下能力已纳入整体架构预留，待 Phase A 稳定上线后按序推进：

### Phase B：全站外壳扩展 + 内核数据与高危动作插件化开放
1. **顶级导航板块扩展（`shell-tab`）**
   - 打破「社区 / 消息 / 探索 / 我的」固定 4 Tab 限制，允许用户个人或站点在 [Shell.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/Shell.tsx)（侧栏与底栏）挂载自定义一级板块，指向任意插件页或聚合视图。
2. **个人全局作用域（`personal` & `shell-dock`）**
   - 真正落地 [docs/plugin-authoring.md](file:///Users/harveyzheng/stuff/hez/hicomu/docs/plugin-authoring.md) 中的 `personal` 与 `both` 作用域：数据按用户隔离，支持外壳级常驻挂件（如跨页不断线的音乐播放器、全局工具条），严格遵守「个人呈现 > 社区呈现」。
3. **博客 / 问答 / 群聊的数据插件化开放**
   - 在 `lib/plugin-api.ts` 中开放细粒度只读与受控写权限（如 `blog.read` / `qa.read` / `chat.read` / `chat.send` / `dm.send`），让第三方与 AI 插件能够读取现有博客、问答、群聊数据，打造全新呈现界面（如 3D 书架博客、可视化数据大屏、自定义阅读器）。
4. **高危写动作确认门（Action Gate）—— 支持「群发消息」等强能力**
   - 涉及发消息（群聊发送、向多位私友/成员群发消息）、修改核心内容等高危 RPC，绝不允许插件静默执行：
   - 插件发起请求 → 宿主弹出不可伪造的原生确认卡片（展示插件名、目标范围与人数、消息正文、速率上限）→ 用户手动点击确认后由内核执行并写入审计日志。
5. **场景内扩展位**
   - 实现 [docs/customization.md](file:///Users/harveyzheng/stuff/hez/hicomu/docs/customization.md) 预留的群聊工具栏与结构化插件卡片（`chat-tool` / `chat-card`，含接龙/投票/引用卡片）及内容详情附挂区（`content-addon`）。

### Phase C：官方插件完全可替换 + 运行态智能生态
1. **官方核心呈现层可替换**
   - 将博客、问答、群聊等内置插件完整对齐至统一插件契约，支持空间在「默认实现」与「社区/自定义实现」间自由切换，底层内核数据无缝共享。
2. **运行态 AI 与受控外部 API 能力代理**
   - 为运行中的插件开放宿主代理的 `hic.ai.*`（让插件本身拥有智能能力，密钥与额度由宿主/用户管控）与受控 Webhook/外部连接器（`hic.http.*`）。
3. **社区共治插件生态**
   - 版本代码 Diff 审阅、权限升级二次确认、空间模板导出/导入自动携带自定义插件与皮肤配置。

---

## 7. Phase A 渐进实施里程碑（每步可独立测试上线）

为确保线上用户全程无感、零中断，Phase A 拆为 5 个清晰可验收的小步：

| 里程碑 | 交付内容 | 验收标准（含线上兼容） |
|---|---|---|
| **A1 · 插件协议与沙箱底座升级** | 扩展 `PluginRecord`（兼容旧 `cp-*`）、新增 `home-widget` / `space-backdrop` / `space-overlay` / `theme-skin` 槽位、本地库托管 `public/plugin-libs/`（先置入 `three`）、受控 `embedDomains`、主题 Token 透传桥、自适应高度、`?safe=1` 逃生舱与访客纯净视图开关 | 现有 `npm test` 全部通过；旧社区/家零迁移正常渲染；家可免审安装并渲染一个 Three.js 背景块与音乐外链块 |
| **A2 · 空间工作室融合与普通模式（`SchemaForm`）** | 升级 `PortalLayoutStudio` 支持「家安装自定义插件」、嵌入 `widget`、管理空间背景层/浮层/皮肤，新增通用 `SchemaForm` 驱动的「普通模式」设置面板；向社区 `builder` 开放协作创作 | 普通用户可在家/社区布局页零代码调节自定义插件参数、拖拽排布 `widget`、切换背景与彩蛋，自动保存与回滚正常 |
| **A3 · 专家模式与真·草稿沙箱工坊** | 升级插件工坊支持三态切换中的「专家模式」（源码、`manifest`、`configSchema`、权限/外链/本地库配置、实时 KV 检视与错误日志）+ 隔离草稿存储的实时可交互预览 + 版本快照一键回滚 | 不写死 `allowApi={false}`，插件在预览中可直接测 `hic.store` / `hic.space` / `hic.config`，报错可捕获展示 |
| **A4 · 站内 AI 极简工坊与模型预设** | 后端流式 AI 代理 `/api/studio/ai/generate`（BYOK Key 仅存 `localStorage`，站点可选配默认模型）、内置常见闭源/开源模型预设、极简对话生成/局部修改/报错一键自修复闭环 | 填入任意预设模型 Key，对话即可生成一个带 `configSchema` 的小部件/Three.js 背景/小游戏彩蛋并一键应用到家或社区 |
| **A5 · PAT 鉴权、Authoring API 与 MCP Server** | 开发者 PAT 管理、`/api/authoring/*` 完整 API、零依赖 `scripts/mcp-server.mjs` 及接入说明文档 | 在本地 Antigravity 挂入 HiComu MCP Server 后，通过自然语言直接给线上/本地的「家」构建并热部署一个自定义插件 |

---

## 8. 体验重构与公共插件生态落地记录（2026-12-06 ~ 12-07）

在 Phase A 底座之上，结合真实使用反馈完成了以下体验定型与生态闭环（对应提交 `ba60b2a`、`6841784`）：

### 8.1 所见即所得装扮台 & 底部流式 AI 命令栏
- **取消孤立工坊**：移除独立 `/studio` 页面与旧版「插件开发」表单（`PluginStudio`），`/studio` 与 `/me/plugins` 分别重定向至对应装扮入口与 `/plugins?tab=mine`，避免割裂。
- **底部极简 AI 输入栏（[SpaceAiBar.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/SpaceAiBar.tsx)）**：固定对齐在画布底部，通过 `/api/studio/ai/stream`（SSE）实时流式反馈思考与生成字数、支持随时中止与一键撤销；内置连通性测试 `/api/studio/ai/test`。
- **跨空间 AI 改写自动派生**：在 [ai-space-agent.ts](file:///Users/harveyzheng/stuff/hez/hicomu/lib/ai-space-agent.ts) 通过 `resolveEditablePluginId` 自动识别非当前空间归属的公共插件，AI 修改时无感在当前空间生成定制副本并原地替换槽位，彻底消除 `wrong_space` 报错且不污染原空间或公共库。
- **专家模式实时联动画布（[ExpertPluginEditor.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/ExpertPluginEditor.tsx)）**：源码修改 300ms 防抖后直接刷新画布上的真实 iframe（FNV-1a 内容指纹强制重建），普通模式 `SchemaForm` 与专家模式自由切换。

### 8.2 「入乡随俗」全局空间沉浸与明暗双主题
- **空间布局级持久层**：在 [c/[slug]/layout.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/app/(app)/c/[slug]/layout.tsx)、[h/[slug]/layout.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/app/(app)/h/[slug]/layout.tsx)（兼容 `getHomeForUser`）与 [explore/layout.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/app/(app)/explore/layout.tsx) 挂载全局 `SpacePluginLayers`，通过 Portal 将 `z-index: 0/1` 的皮肤与动态背景垫在全站外壳 `.hc-frame` 之下，进入设置、博客、问答、全屏插件页均不断档；并以 `data-space-layer-owner` 防止外层让权时误清内层编辑态属性。
- **亮暗双皮肤与按模式生效**：[skin-tone.ts](file:///Users/harveyzheng/stuff/hez/hicomu/lib/skin-tone.ts) 根据浅/深色配置与访客主题自动解析对比度与安全底色；`SpaceBackdropConfig.themeMode`（`all | dark | light`）支持星空等夜景仅在深色模式下生效；全站跨色调切换由 [Shell.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/Shell.tsx) 统一监听协调柔和过渡幕布。
- **Chromium 透明沙盒兼容 & 主题同步**：`backdrop` / `widget` / `page` 的 `iframe` 及其 `srcdoc` 保持 `color-scheme: normal` 防止内核强制白底遮挡背景，同时通过 `themeMode`、`hic.theme.get()` 与 `onChange` 订阅即回放机制确保插件首帧立即拿到正确亮暗色调。

### 8.3 探索空间（`explore`）完整开放与站点管理员权限
- 解除 `lib/plugins/host.ts` 对 `explore` 安装自定义插件的限制，站点管理员可在 `/explore/settings/layout` 自由使用皮肤、动态背景、小部件、AI 装扮与专家模式。
- 补齐 `/api/explore/plugins/[pluginId]/call`（非管理员只读、站点管理员可写入）与 `/explore/p/[pluginId]` 独立插件页（合并模块级 `config`）。

### 8.4 公共插件库（`/plugins`）与审核隔离
- **公共广场 + 一体化新建/编辑弹窗（[PublicPluginLibrary.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/PublicPluginLibrary.tsx)、[PluginEditModal.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/PluginEditModal.tsx)）**：
  - 公共广场支持分类筛选、搜索、热门/最新排序、全站使用统计、交互式安全沙盒预览（切换小部件/背景/全页与浅/深色，并可实时拖动 `configSchema` 参数试玩）、一键安装/升级到目标空间、以及「复制改写（Fork）」到自有空间再创作。
  - 统一的新建/编辑弹窗支持修改名称、自定义版本号、描述、支持形态、HTML 源码、外链域名、内置库与 `configSchema`，支持切换历史版本代码或一键回滚。
- **审核隔离与站点管理升级**：通过 `CommunityPluginVersion.siteApproved` 严格隔离「原空间即时迭代」与「公共库已审稳定版」——已上架插件在原空间继续改写不会泄漏未审代码到其他空间；站点管理后台（[AdminPluginPreview.tsx](file:///Users/harveyzheng/stuff/hez/hicomu/components/AdminPluginPreview.tsx)）过滤未投稿的个人空间插件、待审置顶，并提供多画幅/明暗审核预览。

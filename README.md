# HiComu

社区 + 个人双层的迷你社区站（Next.js App Router，零额外运行时依赖，数据落 `data/` 目录的 JSON/JSONL）。

## Run

```bash
npm install
cp .env.example .env.local   # 填一个长随机的 SESSION_SECRET
npm run dev                  # http://localhost:3000
```

生产方式：`npm run build && npm start`（同样需要 `.env.local`）。

环境变量：

| 变量 | 作用 |
|---|---|
| `SESSION_SECRET` | 会话签名密钥；生产环境必填，缺失会拒绝启动 |
| `HICOMU_DATA_DIR` | 数据目录（默认仓库下的 `data/`），服务器与脚本必须指向同一份 |
| `HICOMU_INSECURE_COOKIES=1` | 纯 HTTP 内网部署时去掉 Cookie 的 `Secure` 标记；HTTPS 部署不要设 |

## 注册与邀请

注册需要站点邀请码，用 CLI 现铸一个（写入 `data/site-invites.json`，单次有效）：

```bash
npm run invite
```

把打印出的码填进 `/register`。

## HC号与用户名

- **HC号**：唯一账号 ID（内部仍是 `username`），注册时选定，不可修改。
- **用户名**：对外展示的名字（内部仍是 `displayName`），可修改，全站唯一。
- 两者共用一套登录命名空间：登录时填 **HC号或用户名** 都可以，大小写不敏感。
- 注册时用户名可留空，默认等于 HC号；如果该名字已被占用，需要另填一个。
- 存量数据不迁移：现有 `username` 就是 HC号，现有 `displayName` 就是用户名。
  历史重名可能还存在；用重名登录会提示改用 HC号，之后改名时逐步收敛。

## Test

```bash
npm test
```

## Acceptance

M1 验收脚本对**运行中的服务器**做端到端检查（设计文档 §10.3 的八项）。两个终端：

```bash
# 终端 1
npm run dev            # 或 npm run build && npm start

# 终端 2
npm run accept         # 即 node scripts/acceptance.mjs
```

脚本自己用 `scripts/mint-invite.mjs` 现铸站点邀请码，所以**服务器和脚本必须共享同一个 `data/` 目录**（默认就是；用 `HICOMU_DATA_DIR` 时两边要设成一样的值）。脚本会注册一次性用户、建一个验收社区，并把其中一个用户直接写成站点管理员（`data/users.json` 里 `siteRole: 'admin'`）——别对着有真实数据的目录跑；需要隔离时：

```bash
HICOMU_DATA_DIR=/tmp/hicomu-accept npm run dev
HICOMU_DATA_DIR=/tmp/hicomu-accept npm run accept
```

可通过 `HICOMU_BASE` 指向别的地址（默认 `http://localhost:3000`）。

通过的输出形如（每项一行 `PASS`，最后一行汇总）：

```
PASS  1. owner creates a private community and mints an invite code — community accept-xxx is private; code ABCD1234
PASS  2. invitee joins via the code and sees group chat + feed — joined; membership visible; chat and feed readable
PASS  3. anonymous post hides its author from other members — owner view: authorUsername null, username absent from the whole payload
PASS  4. DM survives leaving the community — relation persisted; both DMs delivered and readable by A after B left
PASS  5. disabling the feed plugin 404s its API; re-enabling restores the data — disabled → 404; re-enabled → the anonymous post is still there
PASS  6. non-member sees the private community as non-existent — both community GET and content GET return 404
PASS  7. site admin unmasks an anonymous author, audited; non-site-admins rejected — unmasked → bob_xxx; site audit entry recorded (community-admin rejection is covered by unit tests: tests/routes.test.ts)
SKIP (manual)  8. theme switch changes tokens
      1) Open two communities whose theme.primary values differ.
      ...

7/8 checks passed, 1 skipped (manual)
```

任何一项 FAIL 都会让脚本以非零码退出。第 8 项（主题切换改 design token）是纯 UI 检查，脚本只打印 SKIP 和手动步骤：开两个 `theme.primary` 不同的社区 → 顶部切换器来回切 → 顶栏/背景/按钮跟随社区色，切到「消息」恢复个人主题。

## 空间（Space）：社区与家

M1.5 起，社区和家是同一个 `Space` 对象，`kind` 区分：

- `kind: 'community'`：有成员表、加入插件、`private / unlisted / public` 可见性；路由 `/c/<slug>`。
- `kind: 'home'`：只有主人、没有成员表、`self / friends / public` 可见性；地址固定跟随主人的
  HC号，路由 `/h/<HC号>`，不可自定义。朋友判定复用私聊关系表，不另建好友系统。
  M2.5 起，家有自己的个人页、个人博客与「家的设置」（见下）。

数据落在 `data/spaces/<id>/`，索引是 `data/spaces.json`（旧的 `data/communities/` +
`data/communities.json` 已废弃）。从 M1 数据升级：

```bash
# 先停服务器
HICOMU_DATA_DIR=/path/to/data node scripts/migrate-spaces.mjs
```

脚本会备份旧文件为 `*.pre-spaces`，可重复执行。细节见 [`docs/spaces.md`](docs/spaces.md)。

## 私友与探索

- **私友**：关系在 `dm-relations.json`，与社区成员关系独立；退出社区后仍保留。
  `/me/friends` 可加/看私友，私友也是家的 `friends` 可见性依据。
- **探索**：公开社区里可把单条内容设为 `public`；探索是主壳里的一个 tab（和社区/消息/我的
  同一套导航），未登录也能看。匿名内容永不能公开；社区切回私密后旧公开内容立即下线。
  设置里可以关掉探索。

个人资料（用户名、头像颜色、可上传压缩头像）有独立 URL `/me/profile`；外观与探索开关
在「我的 → 设置」。头像图片与颜色全站同一个 `Avatar` 渲染器。

细节与安全边界见 [`docs/social.md`](docs/social.md)；导航/游客/主题规则见 [`docs/interface.md`](docs/interface.md)。

## M2：博客、问答、加入方式与模板

- **博客 / 问答**是官方内容插件，按社区安装（社区设置 → 可安装插件），内容仍走内核
  `Content` 服务：可见性、匿名、隐藏/恢复、审计与探索投影一套规则。
  - 博客：标题 + Markdown 正文；写作页是工具栏 + 无边框文档画布 + 预览，草稿自动存本机。
  - 问答：问题（标题 + 正文）与回答（`parentId` 指向问题）；支持匿名，列表用例行
    「问 / 答」色标区分。
- **加入方式**：`邀请码`（默认）、`申请审批`、`开放加入` 三个官方加入插件。站点/管理员
  在设置里切换；申请队列也在设置里批准/拒绝，成员关系只由内核写入。
- **模板**：设置里导出社区结构（插件、配置、布局、主题，不含成员/内容/媒体/私聊）；
  创建社区时可选官方模板（标准 / 空白 / 博客 / 问答），也可以导入导出的 JSON。
  导入的模板会校验插件 id、主题与大小，并自动补核心群聊和可用的加入插件。

M2 的测试在 `tests/blog.test.ts`、`tests/qa.test.ts`、`tests/templates.test.ts`、
`tests/m2-routes.test.ts`；加入插件的用例在 `tests/joins.test.ts`。

## M2.5：个人「家」

- 家的首页是同一套**有序模块列表**：`space-header` 身份头部、个人博客流、固定文字块等，
  可多块、可排序；不再写死“头像 + 最新 6 篇”。
- 家可装四个官方插件：**空间头部**、**个人博客**（新建家自动启用）、**固定文字块**
  （自己编辑的一段固定文字）与**图片**（一张上传图片 + 说明）；都可多块，在布局页添加。
- **隐私开关**在家设置里：仅自己 / 朋友可见 / 公开，改完立即生效。朋友与公开访客只能看，
  写文章、编辑、隐藏/恢复都只属于主人；文章继承家的可见性，不单独「公开到探索」。
- 家与社区共用内核 `Content`、媒体目录、博客 UI、模块渲染与内核投影；差异只在访问解析
  （`homeAccess`）和版主判定（`canModerateSpace`）。
- 路由：`/h/<HC号>`、`/h/<HC号>/blog`（列表/详情/新建/编辑）、`/h/<HC号>/settings`。
- 测试：`tests/homes.test.ts`、`tests/home-routes.test.ts`、`tests/text-block.test.ts`。

## 主页模块（多实例，社区与家共用）

`SpaceManifest.portal.modules` 是**有序实例列表**，不是“每插件一条”。同一条目包含
`{ id, pluginId, mode, title?, limit, config }`；同一插件可以出现多次。

- 模块类型：`space-header`（头部）、`chat`（群聊入口）、`text-block`（固定文字）、
  `image-block`（图片）、`feed/blog/qa`（入口或信息流）。
- 内容流按页面顺序分区：同一插件的第二条博客流自动从第一篇之后继续取，
  **不会重复前面已经出现的内容**；隐藏条目在切片前排除，不会占条数。
- 固定文字每块独立存文字、标题、对齐、字号、颜色；在布局页的块「设置」里修改，
  不再在主页上内联编辑。
- 图片每块一张，上传到本空间媒体目录，可填说明与替代文字；同样在块「设置」里上传/更换。
- 社区设置 / 家的设置共用独立的**「主页布局与主题」二级页**（`/c|h/<slug>/settings/layout`）：
  **主页本身就是编辑画布**——模块用真实组件实时渲染，直接拖动块上的把手排序，块上「设置」
  改标题/条数/样式；改动自动保存。**添加模块时自动安装/启用对应插件**，没有单独的主页
  插件管理区。主线设置页只保留基本信息/加入/模板/成员等；社区头像与主题色也在这个页面
  （家的主题色同页，头像仍在「我的 → 编辑资料」）。
- 起始布局（`entry / stream / grid / hc`）只负责一键填充，保存后以模块列表为准。
- 社区成员仍可用「我的视图」按实例隐藏；旧偏好里的插件 ID 会隐藏该插件的所有实例。
- 模板导出/导入带完整的 `portal.modules`；旧的 `layout: string[]` 与 M2.6 的无 id
  portal 会在首次渲染/保存时转成带稳定 id 的实例列表。
- 主页读取复用内核 `listContentView` 的可见性/匿名投影，一次 `loadUsers()` 解析用户名。

## 博客的多位置发布（v1，只支持博客）

同一篇博客是一个资产，可以发布在多个空间（家/社区）。入口在**博客写作页的「发布位置」**，
以及**任意家/社区博客列表页的「从博客池添加」**，不是「我的」里的独立功能。

- 写作/编辑页列出你能写的、启用了博客的空间；勾选即把**同一篇博客**发布到那里。
- 博客池把作者已有的博客按 `originalId` 折叠成一条；在某个空间里勾选就把同一篇挂到这里，
  不新建文章。新建博客仍留在创建它的地方；已经在这里的位置会置灰。
- 各位置共享 `originalId`，不是互不相干的新文章；编辑任意一处，标题/正文同步到所有位置。
- 取消勾选只是把那一处**隐藏**（`hiddenBy` 记作者），不是硬删；重新勾选会恢复同一份，
  不会新建重复文章。版主隐藏的位置不能被作者重新勾上。
- 图片在发布时复制到目标空间并改写正文 URL；`mediaMap` 记录源 URL → 目标 URL，之后编辑
  复用，不会每次同步都重复复制。
- 目标必须启用博客；作者必须在那里可写。动态/问答暂不支持。
- API：`POST /api/blog/placements { sourceSpaceId, contentId, spaceIds }`、
  `GET /api/blog/pool?targetSpaceId=…`、`POST /api/blog/pool/attach`；数据层
  `lib/blog-republish.ts`。

**范围边界**：仍不做分类、关注、点赞/评论、多级可见性、搜索排序等 HC 数据能力；
群聊引用卡片仍未实现（M3/M4）。细节见
[`docs/customization.md`](docs/customization.md) 和 [`docs/spaces.md`](docs/spaces.md)。

## 会话（私聊 / 群聊）的实现说明

改动话功能前先看 [`docs/chat.md`](docs/chat.md)：数据模型、已读标记为什么用时间戳而不是计数器、"别人发消息不拽底 / 自己发消息回底"这组相反的规则、滚到顶部加载更早消息的分页与 `scrollTop` 补偿、HC 里可借鉴的做法，以及已经踩过的坑。

## 单进程假设

并发控制用进程内互斥（`lib/store.ts` 的 `withLock`，同一把锁的写操作在内存里排队），**只在单进程内有效**。跑多个实例（多容器 / PM2 cluster）共享同一份 `data/` 会出现并发写丢更新——扩展到多进程需要把锁挪到文件锁或外部协调器，M1 不做。

## 登录失败限流

同一 IP + 同一登录标识（HC号或用户名），10 分钟内失败 5 次即返回 `429` 并带 `Retry-After`；成功登录会清零。
计数落盘在 `data/login-attempts.jsonl`，重启不清零。

默认**不信任** `x-forwarded-for`（攻击者可以伪造它绕过限流）。部署在反向代理后面时设：

```
HICOMU_TRUST_PROXY=1
```

只有在代理**确实会覆盖**该头的情况下才打开它——直连暴露时打开，等于把限流键交给攻击者。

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
  家的门户与插件在 M2.5 接入。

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

## 社区主页形态（M2.6，视觉+布局已实现）

社区主页不再是写死的一种样子：`SpaceManifest.portal` 可选四种形态
`entry / stream / grid / hc`，旧的 `layout: string[]` 仍然兼容并由 `portal` 同步维护。

- `entry`：原来的插件入口列表（仍是可选形态之一）。
- `stream` / `grid`：单列/双列嵌入插件内容流。
- `hc`：HC 博客流形态（品牌条 + 封面网格 + 问答货架），M3 的社区 #1 会用这个预设。
- 设置 → 主页布局：选形态、每个插件切入口/信息流、调顺序和条数；模板导出/导入带 `portal`。
- 主页读取复用内核 `listContentView` 的可见性/匿名投影，一次 `loadUsers()` 解析用户名。

**范围边界**：M2.6 只做视觉+布局；分类、关注、点赞/评论、多级可见性、搜索排序等
HC 功能全部记在设计文档 §13 backlog，不在 M2.6 做。群聊插件卡片仍未实现（M3/M4）。
**M2.5 是个人「家」，不是 M3 的前置；M3 的前置是 M2.6。** 细节见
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

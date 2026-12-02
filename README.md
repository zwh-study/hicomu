# HiComu

社区 + 个人双层的迷你社区站（Next.js App Router，零额外运行时依赖，数据落 `data/` 目录的 JSON/JSONL）。

## Run

```bash
npm install
cp .env.example .env.local   # 填一个长随机的 SESSION_SECRET
npm run dev                  # http://localhost:3000
```

生产方式：`npm run build && npm start`（同样需要 `.env.local`）。

**手机通过局域网测试时用生产构建，不要用 `npm run dev`。** 同一页面本地实测首屏 JS：
开发构建约 **3.6MB**，生产构建约 **0.58MB**，手机上差距很明显。构建后用：

```bash
npm run build
npm run start:lan   # 0.0.0.0 + HTTP 内网 cookie，手机访问 http://<电脑局域网 IP>:3000
```

登录 Cookie 的 `Secure` 现在**按请求实际协议**决定：纯 HTTP 不加（否则浏览器会直接丢掉，
表现为「登录成功但下一页又没登录」），HTTPS 或反代声明 `x-forwarded-proto: https` 时自动加。
所以普通 `npm start` 通过局域网 `http://<IP>:3000` 访问也能保持登录。

`start:lan` 仍会设 `HICOMU_INSECURE_COOKIES=1` 作为保险。HTTPS 部署不要设这个变量。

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
  **HC 社区（slug `hc`）例外**：成员默认互为私友，不用添加/私聊；私友列表显示全部成员，
  DM 和「朋友可见」的家直接开放。其他社区仍按显式关系。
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

- **每个账号默认有家**：第一次打开「我的」或有人点他的头像时自动创建（地址固定 `/h/<HC号>`），
  不需要再点「创建我的家」。HC 社区成员的默认可见性是**朋友可见**（HC 成员默认互为私友），
  其他社区默认公开；主人可在家的设置里改成仅自己/朋友/公开。
- **头像就是入口**：内容作者、评论、群聊/私聊消息、私友、程序的头像都链到 `/h/<HC号>`，
  点进去就是那个人的家。整行/整卡本身已经是链接的地方（消息列表、问答列表、内容卡片）
  保持原来的跳转，避免嵌套链接；从会话/详情页的头像仍可进家。
- 家的首页是同一套**有序模块列表**：`space-header` 身份头部、个人博客流、固定文字块等，
  可多块、可排序；不再写死“头像 + 最新 6 篇”。
- 家可装五个官方插件：**空间头部**、**个人博客**（新建家自动启用）、**固定文字块**
  （自己编辑的一段固定文字）、**图片**（一张上传图片 + 说明）与**音乐**（上传一首
  mp3/m4a/ogg/wav/flac，原生播放器）；前四类可多块，音乐每个空间最多一个，都在布局页添加。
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

## M3：小程序插件、HC 结构模板与迁移

### 小程序（官方社区插件）

- 插件 id `programs`，装在某个社区里；主页模块、导航入口、货架都由这个插件提供。
- 每个小程序是一个**单文件 HTML**，在密封 iframe（`allow-scripts`，没有 `allow-same-origin`）
  里跑：拿不到登录态、读不到站内数据、也跳不出站外。正文只以 JSON 从
  `/api/communities/<id>/programs/<pid>/html` 发出，客户端塞进 `srcdoc`；**不要把它改成
  `text/html`**，否则用户上传的脚本会成为本站文档。
- 两个版本槽位：`live`（已上线）与 `pending`（待审）。作者改版不会让线上版本下线；
  社区站长/管理员审核通过后才替换。驳回只丢掉待审版本，线上版本不动。
- 存储：`hez.storage`（每人 × 每程序一格，1 MB）与 `hez.shared`（每程序一格，所有人共用，
  作者名下 256 KB）。每条共享记录只对盒子暴露「是不是我写的」，不暴露作者。
- 每个作者在每个社区最多 20 个、上传总量 1 MB；下架/恢复不删数据。
- 主要文件：`lib/programs.ts`、`lib/program-data.ts`、`lib/program-shared.ts`、
  `components/ProgramSandbox.tsx`、`components/ProgramsPage.tsx`；路由在
  `app/api/communities/[id]/programs/` 与 `app/(app)/c/[slug]/programs/`。

### HC 结构模板 #0

创建社区时选「HC 社区」（`templateId: 'hc'`，`lib/templates.ts`）会得到今日 HC 的首页结构：
头部 + 博客 6 条 + 问答货架 + 博客 6 条 + 小程序货架 + 博客 20 条 + 群聊入口。
模板只带结构、主题（HC 绿 `#1a7f4b`、暖底 `#faf7f2`）与模块顺序，不带成员/内容/媒体。
主页布局仍可在「主页布局与主题」里改；HC 只是起始布局，不是写死的默认形态。

**第一批 HC 外观（2026-11-30）**：博客/问答都补了 HC 式的搜索、分类 chips、字数/分类
卡片 chrome；问答有精选区、最新/最早/回答最多/换一批排序；HC 模板首页按
「6 → 问答货架 → 6 → 小程序货架 → 20 → 群聊」交错。分类用 HC 原表（博客两级、问答一级），
迁移脚本会把 HC 的 `category` 与 `featuredAt` 一并迁入。博客卡片默认封面沿用 HC 的
**按版块预设 SVG**（`public/feed/covers/`，`lib/feed-covers.ts`）：文章自己的图优先，
没有图就用所在版块的预设，不看子版块；没有版块才退回社区色渐变。

**第二、三批 HC 功能（2026-11-30）**：博客点赞/关注/评论（评论复用 `Content.parentId`，
互动数据在 `blog-social.json`）；博客/问答「只看关注」、问答列表「新」标记；底栏消息
红点；提问/回答支持配图。博客/问答配图在上传前复用**聊天图片压缩规则**
（≤640KB 直通，大图长边≤2560、目标约 1MB、JPEG；GIF 原样保留动画）。站点管理员可在
「我的 → 设置 → 站点公告」编辑全站弹窗；弹窗使用当前主题的 `--hc-*` 变量，读者关掉后
同一版本不再弹，改过公告才会重新出现。HC 旧公告已作为**草稿**导入，不直接打扰读者。

**社区主页样式选项**：管理后台 →「主页布局与主题」→ 社区主页样式，可选「标准」或
「HC 满版」。HC 满版让**社区主页**撑满可用宽度，主页博客流用三列卡片，封面右下角显示
字数，隐藏摘要，问答货架改成横向卡片；HC 模板/迁移社区默认使用满版。博客列表页和
详情页不受影响。
主壳的返回滚动位置也做了恢复：从文章返回上一页会回到进入前的位置，而不是页面顶部。
布局页右上/左侧的「插件」面板可以拖动（标题旁的 ⠿ 把手），位置保存在本机；HC 满版下如果挡住内容，直接拖开即可。HC 的博客互动数据已随迁移导入；问答关注旧数据是 HMAC 匿名
编号，没有服务器 `SESSION_SECRET` 对不回人，报告里会注明。

### HC 迁移

```bash
# HC 服务器：先停服，再打包数据
tar czf hc-export.tgz \
  data/users.json data/blog.json data/blog-images.json \
  data/qa.json data/qa-media \
  data/programs.json data/program-data.json data/program-shared.json \
  data/dm.json

# HiComu 服务器：先停服，再解包执行（--dry-run 先看报告，不写任何文件）
node scripts/migrate-hc.mjs --from /path/to/hc/data --data /path/to/hicomu/data --dry-run
node scripts/migrate-hc.mjs --from /path/to/hc/data --data /path/to/hicomu/data
# 私聊默认迁全部历史（所有真人 direct 会话）；需要收窄时加 --dm-days 30 /
# --dm-since 2026-09-21 / --dm-anchor now，再用 --dm-messages-only 只留窗口内消息；
# --dm-skip 完全跳过私聊。
# 跑完再启动 HiComu
```

脚本做的事与边界：

- 用户：密码 `salt/hash` 原样搬（scrypt 算法相同，密码不用重设）；`username` 不合规会
  规范化成合法 HC号（中文名会加 `hc_` 前缀或短哈希），`displayName` 保留原名，冲突时加
  「（HC）」（HC 区分大小写、HiComu 不区分，只差大小写的两个旧账号会有一个被加后缀）；
  `avatarColor` 规范化；HC 的 `role: owner` → HiComu **站长**（唯一），`role: admin` →
  **管理员**，站长可在「我的 → 设置 → 站点管理」任免管理员；`altOf` 丢弃并写进报告。
  旧 HC 登录名只要不等于新 HC号，就会写成 `loginAliases`，**旧名字仍然能登录**（即使它恰好
  等于自己的用户名也保留，以后改用户名不影响登录）。同一个人有多个只差大小写的旧账号时，
  保留后创建的那个的干净名字；早创建的账号让位（`_hc` / `（HC）`）。只有旧登录名撞上后创建
  账号的 HC号/别名时才无法保留，会单独列出来让人工通知（报告里的 `aliasBlocked` /
  `aliasShadows`）。
  重名策略用 `--conflict rename|skip`（默认 rename，跳过模式不建号也不迁该作者内容）。
- 站点邀请码：HC 的 `invite-codes.json` 继承到 `data/site-invites.json`；已绑定账号的码记为
  已用，未用的继续可用于注册。站长和管理员可在「我的 → 设置 → 站点管理」查看、复制、生成，
  社区设置页也有入口。
- 内容：博客 → `blog` 内容事件；问答问题/回答 → `qa` 内容事件；站级群聊 → 社区群聊
  `chat.jsonl`（问答本来就是匿名，
  迁入后挂在 `hc_archive` 归档账号下，所有读者看到「匿名」）。
  博客可见性映射：HC `public` / `secret` → 社区成员可见（HC 的密钥本来就是全站用户都知道的）；
  HC `private` / `custom` → **仅作者可见**（`visibility: 'author'`，内核新增的一档；
  custom 名单和私密文章密码无法迁移，只有作者本人能看，报告会写清楚）。
  未知可见性一律落到「仅作者可见」，不会静默升级成成员可见。博客列表有「我的文章」
  页签（作者能看到自己的仅自己可见文章），博客/问答列表都有「更早的」翻页。
- 图片：博客 base64 图与 `qa-media` 文件复制进该社区的 `media/`，正文/附件 URL 改写。
- 小程序：`live/pending/hiddenAt/category` 原样保留，个人存储与共享存储按人/按程序搬。
- 群聊：HC 的站级群聊搬进社区 #1 的群聊插件；已撤回的消息不回魂，空消息跳过；
  HC 已不存在的昵称（游客、已删除账号、张宝）挂在 `hc_archive` 下但保留原昵称显示。
- 私聊：只迁 `direct`（真人）会话，且**双方账号都已在 `users.json`**；没有占位账号。
  **默认迁全部历史**；需要只迁最近一段时，用 `--dm-days 30` / `--dm-since <日期>` /
  `--dm-anchor now` 收窄窗口（默认锚点是导出数据的最新消息），再配合
  `--dm-messages-only` 只留窗口内消息。HC 同一对用户的多个会话合并成一个
  HiComu 线程；消息 id 原样保留，图片搬进 `dm-media/<threadId>/`，引用、转发（写成
  「【转发自 X】」）、已读位置、置顶都迁；已撤回消息跳过，过期图片留
  `[图片已过期]` 墓碑。重复跑按消息 id 跳过。
- 不迁：张宝 / 系统公告 / 匿名信 / 本地联系人等非真人会话、收藏、剪贴板、专注、
  设备白名单、全局站点模式；报告里逐项列出。
- 幂等：内容/小程序按原 id 跳过；用户按迁移记录 + 密码 salt/hash 识别；重复跑不会产生
  重复内容，也不覆盖已有 HiComu 账号。
- 生成的社区：`private` + 邀请码、不进目录；默认站主是 HC 的第一个管理员，可用
  `--owner` 指定。报告默认写到当前目录 `hc-migration-report-*.json`，可 `--report` 指定。

**未迁完的 HC 数据（张宝/公告/匿名信/本地联系人会话、收藏、剪贴板、专注等）与实现细节**见
[`docs/hc-migration-backlog.md`](docs/hc-migration-backlog.md)。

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

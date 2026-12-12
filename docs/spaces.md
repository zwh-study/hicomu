# 空间（Space）：社区与家

> M1.5 的落点。社区和家是**同一个容器**，只靠 `kind` 区分；不写第二套插件宿主、内容、
> 媒体或主题系统。设计依据：`docs/superpowers/specs/2026-11-26-hicomu-design.md` §1.1.1。

## 模型

```ts
Space {
  id, kind: 'community' | 'home', slug, name, intro, cover,
  ownerUsername, visibility, templateId, theme, createdAt, hiddenAt
}
```

| | 社区 `kind: 'community'` | 家 `kind: 'home'` |
|---|---|---|
| 归属 | owner + 成员表 | 只有一个 owner，**没有成员表** |
| 加入 | 加入插件（默认邀请码） | 不存在加入 |
| 可见性 | private / unlisted / public | self / friends / public |
| 路由 | `/c/<slug>` | `/h/<HC号>`（与 `/c/` 是两个独立命名空间） |
| 插件 | 有 | 有（同一套 manifest；M2.5 起含博客/固定文字/图片/头部） |

- `Membership.spaceId` 只在社区里存在；`getMembership(home.id, …)` 返回 `null`。
- `Space.visibility` 是两种取值的并集，调用方按 `kind` 解释；社区相关判定仍走
  `communityAccess`，家走 `homeAccess`，统一入口是异步的 `spaceAccess(space, viewer)`。
- 家的 `friends` 直接查私聊关系表（`areFriends`），不另建好友系统。

## 存储

```
data/spaces.json                 # 所有 Space（社区 + 家）
data/spaces/<id>/manifest.json   # 插件清单 / 布局 / 可见性 / 主题
data/spaces/<id>/members.json    # 仅社区
data/spaces/<id>/chat.jsonl      # 群聊插件
data/spaces/<id>/content/…       # 插件内容事件日志
data/spaces/<id>/media/          # 媒体
data/spaces/<id>/audit.jsonl     # 社区审计
```

`data/communities.json` 与 `data/communities/` 是 M1 的旧路径，**代码不再读取**。
`data/space-invites.json` 是旧的 `community-invites.json`（加入仍是社区专属）。
`data/user-communities.json` 保留：它只记"用户加入了哪些社区"，家不在其中。

## 迁移

```bash
# 停服务器后
HICOMU_DATA_DIR=/path/to/data node scripts/migrate-spaces.mjs
```

一次性重写，可重复执行：

1. `communities.json` → `spaces.json`，每条补 `kind: 'community'`；
2. `communities/` → `spaces/`；
3. `community-invites.json` → `space-invites.json`；
4. 递归改键：`communityId` → `spaceId`、`originCommunityId` → `originSpaceId`、
   `perCommunity` → `perSpace`（成员表、内容事件、审计、举报、加入申请、偏好、私聊关系）。

旧文件留在旁边作为 `*.pre-spaces`。本地 `data/` 与测试数据都已跑过；线上部署要自己跑一次。

## 创建

- 社区：`POST /api/communities`（原有流程）。
- 家：`POST /api/homes`，body `{ name?, intro?, visibility? }`；一人一个，地址固定等于主人的
  HC号（`/h/<HC号>`），不可自定义；`/c/` 与 `/h/` 各自独立，社区地址不会占用家的地址。
  「我的」页面在没有家时显示
  创建表单，有家时显示「我的家」链接。
- 表单提交走 **Server Action**（`lib/actions/home.ts`），不是 fetch：只有 Server Action 的
  `revalidatePath('/me')` 会失效客户端的 Router Cache。否则创建完按浏览器返回，「我的」
  还会拿创建前的缓存，继续显示创建表单（2026-11-28 用户报的）。
- 新家的 manifest 自带**空间头部**（`space-header`）与**个人博客**（`blog`），并生成
  `[头部, 博客流]` 的初始模块列表；M2.5 之前建的家会在首次渲染/保存时转换成同样形态。
- 家与社区现在共用同一套模块实例列表（见下文「主页模块」）。

## 家的门户（M2.5，模块化）

家的首页和社区一样渲染**有序模块实例**，不再写死“头像 + 最新 6 篇”：

- 默认模块：`space-header`（主人头像、家的名字、简介、可见性）+ 个人博客流。
- 可加块：固定文字（多块、独立标题/对齐/字号/颜色）、图片（每块一张，带说明）、更多
  博客流、头部等；在「主页布局与主题」里添加/复制/排序/删除。
- 博客未开启时：主人看到去设置的提示，朋友/访客看到「这个家还没有内容」。
- 朋友与公开访客**只能看，不能写**；写文章、编辑、隐藏/恢复都只属于主人。

路由：

```
/h/<HC号>                 家的首页
/h/<HC号>/blog            博客列表
/h/<HC号>/blog/<id>       文章详情
/h/<HC号>/blog/new        写文章（主人）
/h/<HC号>/blog/<id>/edit  编辑（主人）
/h/<HC号>/settings        家的设置（名字/简介/可见性，主人）
/h/<HC号>/settings/layout 主页布局与主题（拖拽 + 实时预览，主人）
```

- 家插件白名单目前是 `space-header`、`blog`、`text-block` 与 `image-block`
  （`lib/homes.ts`）；`feed` / `qa` / 群聊 / 加入插件不接受。
  `image-block` 与 `text-block` 一样是配置型模块：每块一张图，上传到本空间媒体目录。
  `text-block` 是配置型插件：每个模块实例的
  `config` 存文字、对齐、字号、颜色，`title` 存可选标题（≤5000 字），没有内容行或独立
  页面；在布局页的块「设置」里编辑（不再内联），对读者空文字时整块不显示。
  `space-header` 是普通模块插件，可移除或换成 `hero / hc / compact` 样式。
- 文章在家的内核里始终是 `members` 可见性——**家的可见性本身就是隐私开关**，文章继承它；
  不为家提供单独的「公开到探索」。家内容不会进入探索。
- 家没有成员表，主人就是唯一版主：`canModerateSpace` 让主人能看见并恢复自己隐藏的文章；
  普通成员逻辑（`canModerate`）不变。
- 媒体走同一个 `/api/media/<spaceId>/<file>`，按 `homeAccess` 放行；家的配额与社区同为
  200MB。
- API：`PATCH /api/homes/<id>`（名字/简介/可见性）、`PATCH /api/homes/<id>/plugins`
  （安装/启停插件）、`PATCH /api/homes/<id>/portal`（模块列表）、
  `PATCH /api/homes/<id>/portal/modules/<moduleId>`（单块文字）、
  `/api/homes/<id>/content/<plugin>` 与 `/api/homes/<id>/content/<plugin>/<id>`
  （读写/隐藏/恢复）、`POST /api/homes/<id>/media`。

## 主页模块（多实例；社区与家共用）

- `SpaceManifest.portal.modules` 是**有序实例列表**：`{ id, pluginId, mode, title?, limit,
  config }`。同一插件可重复出现；`id` 是实例身份，用于个人隐藏和单块文字编辑。
- 模式：`space-header` → `header`；`chat` → `chat`；`text-block` → `text`；
  `feed/blog/qa` → `entry` 或 `stream`。
- 内容流：同一插件的多个实例按页面顺序分区。第一条显示 1–N 条，第二条从 N+1 继续，
  **不重复**；隐藏条目在切片前排除，不占条数。每个插件每页最多读 120 条。
- 起始布局 `entry / stream / grid / hc` 只是**一键填充**，保存后以模块列表为准；
  `hc` 会生成 HC 形态的头部/博客网格/问答货架/动态流，不再由渲染层写死顺序。
- **布局与主题是独立二级页**：`/c/<slug>/settings/layout` 与 `/h/<slug>/settings/layout`。
  **主页本身就是编辑画布**：模块用真实组件实时渲染，直接拖块上的把手排序，块上「设置」
  改标题/条数/样式；「添加模块」里选择插件，**未安装会自动安装并启用**。改动自动保存。
  社区头像与主题色也在这个页面；家只放主题色（头像在「我的 → 编辑资料」）。主页布局
  相关插件只在这里出现，主线设置页不再单独列出。
- 文字块在布局页的块「设置」里编辑标题/文字/对齐/字号/颜色。
- 旧的 `layout: string[]` 与 M2.6 的无 id portal 在首次渲染/保存时转换成带稳定 id 的
  实例列表；头部/群聊从“预设写死的顶栏”变成普通模块（`space-header` / `chat`）。
- 不接受任意 CSS；样式只走受控字段（头部样式、文字对齐/字号/颜色、流列表/网格）。
- 群聊引用插件内容的卡片仍未实现（M3/M4），见
  [`docs/customization.md`](customization.md)。

## 博客多位置发布（v1，只博客）

- 入口一：博客写作/编辑页的「发布位置」，不是「我的」里的独立功能。
- 入口二：在某个家/社区的博客列表页点「从博客池添加」。博客池把作者已有的博客按
  `originalId` 折叠成一条；勾选后只是把**同一篇博客**挂到当前空间，不新建文章。
  新建博客仍然留在创建它的地方（哪里建放哪里）。
- 同一篇博客在各空间共享 `originalId`；编辑任意一处，标题/正文同步到其他位置。
- 取消勾选只隐藏那一处（`hiddenBy` 记作者），不是硬删；重新勾选恢复同一份，不产生重复。
  版主隐藏的位置，作者不能重新勾上；博客池里把“已在这里”的位置置灰。
- 图片复制到目标空间，`mediaMap` 缓存源 URL → 目标 URL，后续编辑复用，避免重复复制。
- 目标必须启用博客且作者可写；动态/问答暂不支持。
- API：`POST /api/blog/placements { sourceSpaceId, contentId, spaceIds }`、
  `GET /api/blog/pool?targetSpaceId=…`、`POST /api/blog/pool/attach { targetSpaceId, items }`；
  数据层 `lib/blog-republish.ts`。

## 回归

- `tests/communities.test.ts` 的 `spaces (M1.5)`：一人一个家、地址跟随 HC号、与社区地址的
  冲突、两种 kind 的路由互斥、owner/friend/public/none 四种访问结果。
- CDP 实测：迁移后的社区群聊/动态可读；「我的」创建家 → `/h/<HC号>`；朋友 200、
  陌生人 404；`/c/<家>` 与 `/h/<社区>` 都 404。
- M2.5：`tests/homes.test.ts`（建家带头部/博客、主人唯一可写、可见性钳制、隐藏/恢复、
  家媒体）；`tests/home-routes.test.ts`（设置/插件/内容/媒体/模块 API 的主人门槛与
  朋友/公开读取）；`tests/text-block.test.ts`（固定文字的解析、长度与容错读取）。
- 主页模块：`tests/portal.test.ts`（多实例解析、起始布局、同一插件多条流的去重、
  文字块每实例 config、模板往返）。
- 博客多位置：`tests/blog-republish.test.ts`（发布到多个空间、共享 originalId、编辑同步、
  图片复制与 mediaMap、取消/恢复位置、版主隐藏不能被作者恢复、非作者拒绝；博客池折叠、
  挂载、已存在跳过与接口权限）。

## 社区头像（2026-11-28）

- `Space.avatarImage` 是一个可选 URL，指向**该社区自己的** `/api/media/<spaceId>/<file>`；
  null 时用主题色 + 社区名首字。
- 上传走社区媒体路由 `POST /api/communities/<id>/media`（成员限定），客户端先
  `compressAvatarImage` 压到长边 512 / 约 256KB；再用 `PATCH /api/communities/<id>`
  `{ avatarImage }` 写进社区。服务端只接受属于这个社区的媒体 URL，别的社区/外链返回 400。
- 显示：社区切换器（含弹层）、消息列表的群聊行、社区门户 hero、探索卡片的社区标记。
  统一走 `components/Avatar.tsx`，它的图片白名单同时允许 `/api/avatars/` 与 `/api/media/<uuid>/`。
- 测试：`tests/routes.test.ts` 的社区头像用例（本社区媒体通过、别的社区 400、清空）。

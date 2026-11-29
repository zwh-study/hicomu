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
| 插件 | 有 | 有（同一套 manifest；家的门户在 M2.5） |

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
- 家目前是**极简容器页**：标题、主人、可见性、访问身份。门户与家插件在 M2.5。

## 社区主页形态（M2.6，M3 前置；工作区已实现）

- `SpaceManifest.portal?: { preset, modules }`，四种形态 `entry / stream / grid / hc`；
  旧 `layout: string[]` 兼容，并在保存 portal 时同步维护。`entry` 是可选形态之一，
  `hc` 是 HC 式博客流，不是写死的默认。
- 方向：站长可以在门户里**插入插件信息流**（动态最新、问答最新、博客最新、小程序货架），
  并选择**预设排列形式**；设置 → 主页布局可调形态、入口/信息流、顺序与条数。
- **排期修正（2026-11-29）**：这一项单列 M2.6，是 M3（HC 社区 #1）的前置；
  M2.5 是个人「家」，不是前置。
- 布局是 manifest 里的结构化配置，内核校验；不接受任意 CSS，也不做自由拖拽。
- 信息流直接读插件已有内容并走可见性投影，不复制数据、不给热路径新增请求。
- 群聊引用同一批插件内容（小程序/问答/动态/接龙卡片）的设定，见
  [`docs/customization.md`](customization.md)。现在主页仍只是按启用顺序列入口。

## 回归

- `tests/communities.test.ts` 的 `spaces (M1.5)`：一人一个家、地址跟随 HC号、与社区地址的
  冲突、两种 kind 的路由互斥、owner/friend/public/none 四种访问结果。
- CDP 实测：迁移后的社区群聊/动态可读；「我的」创建家 → `/h/<HC号>`；朋友 200、
  陌生人 404；`/c/<家>` 与 `/h/<社区>` 都 404。

## 社区头像（2026-11-28）

- `Space.avatarImage` 是一个可选 URL，指向**该社区自己的** `/api/media/<spaceId>/<file>`；
  null 时用主题色 + 社区名首字。
- 上传走社区媒体路由 `POST /api/communities/<id>/media`（成员限定），客户端先
  `compressAvatarImage` 压到长边 512 / 约 256KB；再用 `PATCH /api/communities/<id>`
  `{ avatarImage }` 写进社区。服务端只接受属于这个社区的媒体 URL，别的社区/外链返回 400。
- 显示：社区切换器（含弹层）、消息列表的群聊行、社区门户 hero、探索卡片的社区标记。
  统一走 `components/Avatar.tsx`，它的图片白名单同时允许 `/api/avatars/` 与 `/api/media/<uuid>/`。
- 测试：`tests/routes.test.ts` 的社区头像用例（本社区媒体通过、别的社区 400、清空）。

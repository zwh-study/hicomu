# 私友与探索（2026-11-28）

## 私友

- **关系存在 `data/dm-relations.json`**，与任何社区成员关系独立：退出社区、退光所有共同社区，
  私友仍在，聊天记录也不受影响。这是用户明确要的语义。
- 添加需要**至少一个共同社区**（或已有关系）；不能加自己。一人可有多位私友。
- 私友同时用于**家的 `friends` 可见性**（`homeAccess` → `areFriends`），不另建好友表。
- API：`GET /api/friends`、`POST /api/friends {username}`。
- UI：`/me/friends`（我的 → 私友）列出私友和同社区可加的人；私友行可直接「发消息」。
- 测试：`tests/dm.test.ts`（关系活过退社区）、`tests/routes.test.ts`（API 权限/持久化）。

### 后续方向：双方共同同意（2026-11-29 记录，具体策略未定）

用户明确：**后续私友要改成需要双方共同同意的好友**。当前实现（单方添加/私聊即互为私友、
不可解除）只是过渡；具体策略还没想好，先不改代码。

待定项：

- 申请/接受/拒绝/撤回的完整流程；是否允许附言。
- 发私聊是否仍自动建立好友关系，还是把「能私聊」与「是好友」拆开。
- 解除好友 / 拉黑是否同时做；解除后历史私聊如何处理。
- 家的 `friends` 可见性是否继续等于好友表，还是改成显式白名单。
- 已有 `dm-relations.json` 存量关系如何迁移（全部转 pending？保留为好友？只当私聊联系人？）。
- 好友申请的通知与红点（目前没有通知能力）。

在策略定下来之前，现有行为保持不变。

## 探索

两个开关同时成立，内容才会进入探索：

1. **社区本身是 `public`**；
2. **那条内容 `visibility: 'public'`**（默认 `members`）。

匿名内容永远不能公开（`createContent` 强制 `members`）。私有/非公开社区的内容仍被
`clampContentVisibility` 钳到 `members`。

- 读取：`lib/explore.ts` 的 `listPublicExplore()`。只取**当前**是 public、未隐藏的社区里，
  `visibility === 'public' && !hiddenAt && !anonymous` 的内容；作者用显示名；媒体只保留
  本社区媒体路由的 URL。社区从 public 切回 private 后，旧公开内容立即不再出现。
- 页面：`/explore` 是主壳里的一个 **tab**（和 社区/消息/我的 同一套导航、同一套卡片），
  不是站外独立页；未登录可看。社区页对游客是空的（7.2），公开内容都在探索。
  设置里关掉探索后，导航隐藏该 tab，访问 `/explore` 只显示已关闭提示。
- 媒体：`/api/media/<spaceId>/<file>` 允许游客读 **public 社区**的媒体；private/unlisted
  仍 404，缓存头对公开媒体为 `public`。
- 发布 UI：创建/设置社区可选 `public`；动态编辑器在 public 社区出现「公开到探索」勾选；
  动态卡显示「公开」徽章。
- 测试：`tests/explore.test.ts`（公开/私有/匿名/隐藏/切回 private）；`tests/routes.test.ts`
  的游客媒体用例；CDP 实测了「登录发布公开动态 → 退出登录 → 游客在 /explore 看到」。

## 个人资料与头像（2026-11-28）

- **身份字段**：`User.username` = **HC号**（唯一、不可改，登录用）；`User.displayName` =
  **用户名**（可改、全站唯一，展示用）；另有 `avatarColor`（`#rrggbb`）、`avatarImage`
  （我们自己的 `/api/avatars/<file>`，可为 null）。两者共用登录命名空间，HC号与用户名
  都不能和对方重名；登录可填任一，大小写不敏感。
- **全局统一**：`components/Avatar.tsx` 是唯一渲染器 —— 有图片用图片，没有才用颜色 +
  用户名首字。Shell 顶栏、消息收件箱、顶部横幅、新建私聊、私友页、我的、家、探索作者
  全部走它；消息收件箱的 `Conversation` 也带 `avatarColor/avatarImage`，不再有"灰色占位"。
- **上传**：客户端 `compressAvatarImage` 压到长边 512 / 约 256KB（小文件直通），
  `POST /api/avatars` 落 `data/avatars/`，`updateProfile` 立刻写回用户；`DELETE` 清空。
  `GET /api/avatars/<file>` 不需要登录（头像会出现在公开内容旁），文件名是 UUID。
- **修改入口**：`components/ProfileEditor.tsx` 有独立 URL `/me/profile`；「我的」和家的
  主人视图只放链接，不再把编辑器裸着铺在外面。名字/颜色走 `PATCH /api/auth/me`。
- **测试**：`tests/users.test.ts`（字段校验）、`tests/routes.test.ts`（上传/编辑/移除/公开读取）、
  `tests/image-compress.test.ts`（头像预算）；CDP 实测了改名、换色、上传 5.6MB 图压到
  43KB、顶栏/收件箱/聊天署名/探索作者四处同步。

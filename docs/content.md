# 社区内容：隐藏与恢复

> 动态流（feed）、博客、问答的内容都存在一条 append-only 事件日志里
> （`spaces/<id>/content/<plugin>.jsonl`），当前事件：
> `create` / `update` / `hide` / `unhide`。**不做物理删除**，恢复靠追加事件。

M2 追加了三个可选字段，仍是同一套内核：

- `title`：博客文章与问答问题的标题（≤ 120 字符）。
- `format`：`markdown` 表示正文按 Markdown 渲染；缺省是纯文本。
- `parentId`：问答回答指向它的问题；顶层内容没有该字段。读取时用
  `listContentView({ parentId: null })` 取问题、`parentId: '<id>'` 按时间正序取回答。

Markdown 渲染器（`lib/markdown.ts`）先转义所有用户文本，只输出白名单标签；
链接/图片只放行 http(s)、站内路径和 mailto（图片不放 mailto）。

## 权限

| 动作 | 谁可以 | 事件 | 审计 action |
|---|---|---|---|
| 隐藏（DELETE） | 作者本人，或站长/管理员 | `hide` | `content.hide` |
| 恢复（PATCH `{action:'restore'}`） | **只有站长/管理员** | `unhide` | `content.restore` |
| 编辑（PATCH `{body}`） | 只有作者 | `update` | — |

- 已隐藏再隐藏、已可见再恢复都是 **no-op**，不追加重复事件或审计行。
- 匿名内容：`hide` / `unhide` 事件的 `by` 一律写 `null`，避免任何记录反向指向作者；
  审计记的是操作的管理员（他们的身份不是秘密）。

## 读取投影（listContentView）

- **普通成员（包括作者）看不到隐藏内容**。作者点的是「删除」，行就该直接消失；
  被管理员隐藏的内容对作者也一视同仁地消失。
- **站长/管理员仍能看到**隐藏内容（灰底 +「已隐藏」），并显示「恢复」按钮——
  这是报告过的 bug：之前能隐藏却没有恢复入口。
- 作者在自己的帖子上看到的是「删除」，管理员在别人的帖子上看到的是「隐藏」。

## API

- `DELETE /api/communities/<id>/content/<plugin>/<contentId>` → 隐藏
- `PATCH  .../<contentId>` body `{ action: 'restore' }` → 恢复
- `PATCH  .../<contentId>` body `{ body: string }` → 编辑

## 回归

`tests/content.test.ts`：隐藏权限、匿名不泄露作者、隐藏后各类视图的可见性、
恢复权限与幂等、审计顺序。

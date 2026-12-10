# Space Studio Unification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把模块管理统一迁入新布局画布，替换行内设置与默认控件样式，并提供可逆的旧排布恢复。

**Architecture:** 发布状态与画布草稿独立，旧排布快照只保存模块引用顺序。Home 与 Community 使用同一个编辑画布和同一套模块表单；画布操作控件和设置窗口位于独立编辑层，不影响访客模块的几何尺寸。

**Tech Stack:** Next.js App Router、React、TypeScript、CSS Grid、Vitest、Chrome 浏览器冒烟验收。不新增运行时依赖。

**Spec:** `docs/superpowers/specs/2026-12-10-space-studio-unification-design.md`

## Global Constraints

- 「旧列表渲染仍是兼容与恢复目标，而不是第二个管理界面。」仍未升级的 Space 无须迁移即可显示原首页。
- 「快照记录旧列表的模块引用和顺序，不备份或回滚插件数据、内容、主题、权限。」桌面/手机仍独立；共享模块内容和配置。
- 「模块级设置不在网格里展开。」保留既有上传与插件权限，不改 Explore、独立插件页、市场、皮肤/背景/浮层设置。
- 测试沿用已知 3 项基线失败，不掩盖新增失败；从另一台电脑访问的预览服务绑定 `0.0.0.0` 并给出实际局域网链接。

## Review Focus

1. 已升级到首版画布的空间缺少历史快照：只能恢复当前兼容顺序，并在 UI 中如实标注（任务 1）。
2. 恢复时有停用或已移除模块：不得绕过权限、安装或复活模块（任务 1）。
3. 偶然打开或取消设置、上传完后关闭窗口：不提交模块配置；过时窗口不能覆盖其他人的改动（任务 2）。
4. 手机隐藏与双端移除同一模块：前者不改模块实例；后者清除画布引用，不卸载插件（任务 3）。
5. 选中或打开编辑窗口后卡片宽高和位置改变，尤其在手机/暗色及触屏布局：窗口和工具必须与网格流分离（任务 4）。

## 文件分工

- `lib/{types,portal,portal-config,portal-layout}.ts` 和现有 portal API：快照、发布状态、并发保护。
- `components/PortalModuleSettingsDialog.tsx`、`components/PortalModuleFields.tsx`：独立窗口与共享表单；工作室承接数据提交，不把模块业务搬进窗口外壳。
- `components/{PortalLayoutStudio,PortalLayoutControls,PortalGridEditor}.tsx`：新版入口、模块动作、还原预览；`lib/portal-studio-modules.ts` 负责可测试的双端放置操作。
- `components/PortalGrid.tsx`、`app/styles/portal.css`：访客网格保持原样，交互装饰限定于工作室。浏览器测试放入 `scripts/check-space-studio.mjs`。

---

### Task 1：分离已保存的双端排布与当前发布版本

**Files:** `lib/types.ts`、`lib/portal.ts`、`lib/portal-config.ts`、`lib/portal-layout.ts`、`app/api/{homes,communities}/[id]/portal/route.ts`、`app/(app)/{c,h}/[slug]/page.tsx`；`tests/portal-layout.test.ts`。

**Interfaces:** 在 `PortalConfig` 增加 `legacySnapshot?: { source: 'pre_grid' | 'compatibility'; moduleIds: string[] }` 与 `publishedLayout?: 'legacy' | 'grid'`；缺省时有 `layouts` 即维持当前 grid 行为，否则 legacy。`publishedPortalView(portal: PortalConfig, visible: readonly ResolvedPortalModule[]): { layout: 'legacy' | 'grid'; modules: ResolvedPortalModule[] }`。`PATCH /portal` 新形态 `{ publishLayout: { expected: PortalConfig; target: 'legacy' | 'grid' } }`，复用当前路由鉴权及 `409`。

- [ ] 新增 RED：`restore_and_republish_preserve_saved_grid` 断言首次在 `[A,B]` 显示旧列表的空间发布，后续改画布再恢复，`legacySnapshot.moduleIds` 仍是 `[A,B]`、`layouts` 仍等于最后保存版本；重新发布后不重置任一端。`backfills_compatibility_snapshot_once` 以已有 grid 且无快照构造记录，只读结果不写文件，首次写入标注 `compatibility`。`restore_filters_missing_or_hidden_modules` 断言 A 不可访问时只返回 B，安装列表不变；`stale_publish_is_rejected` 断言旧快照请求返回 409、当前发布状态未变。
- [ ] `npm test -- tests/portal-layout.test.ts tests/portal.test.ts`，确认 RED 是缺少新发布能力。
- [ ] 锁内校验、保存和派生恢复顺序。首次应用预设保存 `pre_grid` 快照并发布；已存在 grid 时修改布局本身不隐式切换发布状态。普通保存和 Agent 动作不得覆盖服务端快照或发布状态；读盘时容忍快照中的失效引用。仅在选择已发布视图后传参给原渲染器：流内容先按模块原顺序加载，再按恢复快照展示，保持现有去重规则。不把恢复实现为 `layouts: null`；原先撤销首次布局时改为恢复发布状态，保留已经保存的双端画布。
- [ ] 重跑任务测试及 `npx --no-install tsc --noEmit`；通过后提交 `feat: restore saved legacy portal order without losing the grid`。

### Task 2：把模块表单抽离成独立设置窗口

**Files:** 新增 `components/PortalModuleFields.tsx`、`components/PortalModuleSettingsDialog.tsx`；修改 `components/PortalLayoutStudio.tsx`、`lib/portal.ts`、`app/api/{homes,communities}/[id]/portal/route.ts`、`app/styles/portal.css`；测试 `tests/portal-layout.test.ts`。

**Interfaces:** `PortalModuleFields` 根据 `draft: PortalModule`、`plugin: PluginManifest`、`onChange(next: PortalModule): void` 和现有上传回调渲染共享字段；`PortalModuleSettingsDialog` 接收同一表单及 `onSave`/`onCancel`；保存请求 `{ editModule: { expected: PortalConfig; module: PortalModule } }`，目标取稳定 `module.id`，空间、插件关联不变。

- [ ] 新增 RED：`save_module_edit_updates_only_the_target_instance` 断言保存文字标题和配置后其他模块、`layouts`、`legacySnapshot`、已发布模式均不变；`stale_module_dialog_does_not_overwrite_shared_config` 断言旧快照提交返回 409；`cannot_rebind_module_plugin_from_dialog` 断言试图修改 `pluginId` 返回 400 且原数据不变。用现有开发浏览器记录设置展开导致相邻卡片偏移的现象，作为任务 4 的可复现前置结果。
- [ ] `npm test -- tests/portal-layout.test.ts`，确认缺少窗口提交请求时失败。
- [ ] 抽出 Home/Community 的头部、文字、图片、音乐、内容流以及自定义 SchemaForm 字段；保留上传；专家代码编辑保留现有独立提交入口，不跟模块设置草稿一起保存。设置在原生 `<dialog>` 顶层显示，桌面居中、手机全屏；Escape 取消并归还焦点。编辑字段与上传结果先写本地草稿，不触发旧自动保存；明确保存才 PATCH，失败保留草稿。Explore 保留原交互，复用同一字段时不改其已有提交方式。
- [ ] 重跑任务测试及类型检查；打开、修改、取消一个文字设置，确认没有模块 PATCH；通过后提交 `feat: edit portal modules in a dedicated dialog`。

### Task 3：把模块操作和发布恢复接入同一画布

**Files:** 新增 `lib/portal-studio-modules.ts`、`tests/portal-studio-modules.test.ts`；修改 `components/{PortalLayoutStudio,PortalLayoutControls,PortalGridEditor}.tsx`、必要时 `tests/portal-layout.test.ts`。

**Interfaces:** `type StudioModuleAction = { type: 'hide'; id: string; device: PortalDevice } | { type: 'remove'; id: string }`；`applyStudioModuleAction(portal: PortalConfig, action: StudioModuleAction): PortalConfig`。工作室统一入口向编辑器提供 `onOpenSettings(id)`、`onDuplicate(id)`、`onRemove(id)`、`onAddExisting(id, device)`；发布操作复用任务 1 的 PATCH，设置复用任务 2 的窗口。

- [ ] 新增 RED：`hide_removes_only_one_placement` 断言 `mobile` 去掉 A、`desktop` 和 `modules` 原样；`remove_prunes_both_placements_without_uninstall` 用现有保存接口实测模块消失、安装仍在且发布与旧快照保留；`restore_then_edit_grid_keeps_legacy_published` 断言恢复后普通画布编辑不会自动重新发布。
- [ ] `npm test -- tests/portal-studio-modules.test.ts tests/portal-layout.test.ts`，验证预期失败。
- [ ] Home/Community 切到唯一画布，未发布过的旧空间可从只读的一列预览起步或选快速开始。复用现有插件选择与装载权限；自定义模块和被隐藏模块都可从资源面板操作，复制保持配置但有新 ID；移除确认一次。增加「恢复旧排布」与「发布双端布局」预览确认，显示兼容快照来源。沿用现有 Agent 提案和本端微调；恢复后预览旧版并不回到旧编辑器。Explore 保留旧组件分支。
- [ ] 重跑任务测试和类型检查；浏览器从新画布添加、复制、设置、隐藏、移除并完成发布往返，确认没有旧管理页切换；通过后提交 `feat: unify module management and layout publishing in the studio`。

### Task 4：将编辑工具从网格流中分离，补齐样式与浏览器验收

**Files:** `components/{PortalGrid,PortalGridEditor,PortalLayoutControls,PortalLayoutStudio,PortalModuleSettingsDialog}.tsx`、`app/styles/portal.css`；`scripts/check-space-studio.mjs`（新增，用现有 Node 与 Chrome CDP，不加依赖）。

**Interfaces:** `PortalGridEditor` 在稳定 `data-module-id` 上提供选中状态 `data-selected`，工具条和角落手柄为编辑层，`[role=dialog]` 或原生 `dialog[open]` 为设置窗口；访客 `PortalGrid` 无编辑工具。脚本参数：`BASE_URL` 为绑定 `0.0.0.0` 的隔离实例局域网地址，`CHROME_BIN` 为本机浏览器，测试数据与现有站点隔离。

- [ ] 写 RED 浏览器断言：在桌面和 390px 视口，记录相邻模块 `getBoundingClientRect()`，选择模块、开关设置前后各边偏差不超过 1 CSS px；取消不发模块写请求；按 Tab 和 Escape 能打开、关闭、回焦；拖动时出现对齐线，结束后清除；在暗色下编辑按钮使用主题而非默认 UA 控件，访客页没有编辑工具。
- [ ] 对当前运行版本执行脚本并确认缺失编辑层/样式的预期失败。
- [ ] 控件使用 HiComu 按钮与主题变量，统一设备和保存工具栏；选中卡片用外轮廓、边角手柄与悬浮操作区，不占用网格轨道。使选择、触屏、键盘路径和对齐线共存；窄布局使用全屏窗口，不依赖悬停。
- [ ] 重跑 Chrome 冒烟、`npx --no-install tsc --noEmit`、`npm run build` 和 `npm test`，检查无新增失败；使用实际 LAN 链接确认开发站点可达。提交 `style: integrate portal editing controls with the HiComu canvas`。

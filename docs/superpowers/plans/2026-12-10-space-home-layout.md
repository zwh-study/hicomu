# Space Home Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Home 和 Community 首页提供可选的双端布局预设，以及带对齐辅助的独立桌面/手机编辑。

**Architecture:** `PortalConfig` 增加可选的双端排布，按稳定模块 ID 引用现有 `portal.modules`。访客页和工作室复用布局解析与模块渲染；普通模式与 Agent 经过同一套权限和保存边界。没有新字段的空间保留原有渲染路径。

**Tech Stack:** 现有 Next.js App Router、React、TypeScript、CSS Grid、Vitest；不引入新的布局或浏览器测试依赖。

**Spec:** `docs/superpowers/specs/2026-12-10-space-home-layout-design.md`

## Global Constraints

- 「角色提供默认位置和大小，而不是内容类型限制。」不按空间类型预选布局或焦点内容；热门与宣言只是范例。
- 「旧空间主动升级。」预览、取消和访问旧空间均不能写入；未被排布引用的模块保留，禁止自动安装、卸载或删除。
- 「桌面和手机分别保存位置、尺寸、阅读顺序和可见性」；模块配置和个人隐藏共用 ID；保留社区 owner/admin/builder 和 Home 主人权限。
- 「本轮不重建插件或内容系统。」不碰 Explore 排布、独立插件页、皮肤、背景、浮层及热度算法。浏览器预览从局域网验证时监听 `0.0.0.0`。

## Review Focus

1. 两个管理员同时操作：过时的布局写入应提示刷新，不能悄悄覆盖另一端（任务 1）。
2. 同一插件两条流遇到移动或切换入口：现有内容切片不被重排，访客隐藏仍生效（任务 2）。
3. 工作室已有普通配置自动保存：稍后抵达的旧请求不能把刚确认的预设清掉（任务 3）。
4. 靠近参考线但吸附后会撞到另一模块：不得吸附到非法位置（任务 4）。
5. Agent 混合「移动」与「安装」或使用过时快照：不得执行任何一部分（任务 5）。

## 文件分工

- `lib/types.ts`、`lib/portal-layout.ts`、`lib/portal-config.ts`、`lib/portal.ts`：类型、校验、兼容读取、锁内布局写入；现有 Home/Community portal route 维持鉴权。
- `components/PortalGrid.tsx`、`components/PortalModules.tsx`：共享排布与既有模块渲染；通过 Home/Community 页面接入，不改独立插件页。
- `lib/portal-layout-presets.ts`、`components/PortalLayoutStudio.tsx`、`components/PortalGridEditor.tsx`：预设、草稿、双端切换和画布交互；`lib/portal-layout-guides.ts` 负责可测试的对齐计算。
- `lib/ai-space-agent.ts`、`app/api/studio/ai/stream/route.ts`、`components/SpaceAiBar.tsx`：无写入提案和确认；继续走既有 portal route 写入。

---

### Task 1：保存和读取双端布局，不改旧空间

**Files:** `lib/types.ts`、`lib/portal-layout.ts`（新增）、`lib/portal-config.ts`、`lib/portal.ts`、`app/api/{homes,communities}/[id]/portal/route.ts`；测试 `tests/portal-layout.test.ts`（新增）、`tests/portal.test.ts`、`tests/home-routes.test.ts`。

**Interfaces:** `PortalDevice = 'desktop' | 'mobile'`；`PortalPlacement = { moduleId: string; x: number; y: number; w: number; h: number; presentation?: 'entry' }`；`PortalLayouts = Record<PortalDevice, PortalPlacement[]>`；`PortalConfig.layouts?: PortalLayouts`。数组顺序是阅读顺序；缺席就是该端不显示。零基整数网格，桌面 12 列、手机 4 列；有效矩形不越出列宽或 200 行的保存上限，未占用的尾部行不渲染。`parsePortalLayouts(raw: unknown, modules: readonly PortalModule[]): PortalLayouts`；`savePortalLayouts(spaceId: string, actor: string, input: { expected: PortalConfig; layouts: PortalLayouts }): Promise<PortalConfig>`。

- [ ] 先加失败测试：`legacy_has_no_layouts` 断言旧数据不生成新字段；`rejects_invalid_placement` 断言重复、越界、重叠、陌生 ID 拒绝；`rejects_stale_layout_write` 用同一快照保存两次，第二次冲突、文件仍是第一次保存值；权限测试覆盖社区未授权成员和非本人 Home。
- [ ] 运行 `npm test -- tests/portal-layout.test.ts tests/portal.test.ts tests/home-routes.test.ts`，确认新断言因缺少能力失败。
- [ ] 实现解析和保存：portal PATCH 增加 `{ layoutEdit: { expected, layouts } }` 形态，沿用原角色检查；冲突返回 `409`。锁内比对解析后的当前配置（旧空间用现有只读解析生成的稳定 ID 快照），只更新布局；保留插件安装、层配置和模块。旧 full-save 形态在不提交布局字段时保留最新双端布局并剔除已删除模块的引用；旧入口不允许覆盖新布局。容忍读盘时的失效引用，严格校验新写入。避免用会落盘的 `loadEditablePortal` 构造预览。
- [ ] 重跑本任务测试，并执行 `npx --no-install tsc --noEmit`；通过后仅提交本任务明确列出的文件。

### Task 2：同一个模块渲染器接入桌面和手机首页

**Files:** `lib/portal-layout.ts`、`components/PortalGrid.tsx`（新增）、`components/PortalModules.tsx`、`components/CommunityHome.tsx`、`app/(app)/{c,h}/[slug]/page.tsx`、`app/globals.css`；测试 `tests/portal-layout.test.ts`、`tests/portal.test.ts`。

**Interfaces:** `resolvePortalPlacements(layout: readonly PortalPlacement[], visibleModules: readonly ResolvedPortalModule[]): Array<{ placement: PortalPlacement; module: ResolvedPortalModule }>`；`PortalGrid` 接受 `layouts`、已通过现有权限与个人隐藏过滤的模块、可选 `device` 预览覆盖值和复用的 `PortalModuleView` 所需参数。没有 `layouts` 时继续用现有 `PortalModules` 路径。

- [ ] 先加失败测试：`only_places_visible_modules` 断言隐藏、停用和失效 ID 不出现；`mobile_entry_does_not_reslice_blog` 断言调整手机顺序及入口展示后，两条同插件博客流里原本的内容 ID 分配不变；`unsupported_entry_keeps_normal_view` 断言没入口的模块不切换展示。
- [ ] 运行 `npm test -- tests/portal-layout.test.ts tests/portal.test.ts`，验证预期失败。
- [ ] 在既有模块内容装载完成后应用排布；只挂载当前端的一套模块，避免两个 iframe/音频实例同时存在。以 768px 为断点，工作室可覆盖；按当前端数组顺序输出可聚焦内容。入口使用已有导航/独立页，不生成新路由；布局类名沿用现有主题变量。
- [ ] 重跑测试及类型检查；在浏览器检查桌面与手机断点、两端阅读顺序和同一 iframe 只挂载一次，再提交本任务文件。

### Task 3：在普通模式提供可取消的多预设预览

**Files:** `lib/portal-layout-presets.ts`（新增）、`components/PortalLayoutStudio.tsx`、`app/(app)/{c,h}/[slug]/settings/layout/page.tsx`；测试 `tests/portal-layout-presets.test.ts`（新增）、`tests/portal.test.ts`。

**Interfaces:** `type HomeLayoutPreset = 'focus' | 'index'`；`buildPortalLayouts(input: { preset: HomeLayoutPreset; modules: readonly PortalModule[]; focalModuleId?: string; entryModuleIds: readonly string[] }): PortalLayouts`；`PortalLayoutStudio` 接收 `initialPortal: PortalConfig`，预览状态与最后已保存配置分离。

- [ ] 先加失败测试：`focus_requires_explicit_selection` 断言不按空间类型、模块名或插件 ID 推断焦点；`index_and_focus_make_distinct_dual_layouts` 断言同一输入可得两种不同双端结构，仅引用选中的已有模块；`old_autosave_preserves_committed_grid` 断言普通配置保存不会清掉已确认布局。
- [ ] 运行 `npm test -- tests/portal-layout-presets.test.ts tests/portal.test.ts`，验证预期失败。
- [ ] 实现「主角型」「索引型」和模块选择、双端预览、确认/取消。预览复用 `PortalGrid`；进入布局确认前等待未完成的普通保存，且冲突时保留草稿并提示刷新。新布局撤销用同一保存入口；此流程不调用安装 API，不改变旧起始布局的存档。现有模块不足时显示空状态，不注入示例内容。
- [ ] 重跑测试及类型检查；浏览器确认切换和取消没有 PATCH，确认只写一次双端排布；提交本任务文件。

### Task 4：独立编辑各端，提供对齐线和吸附

**Files:** `lib/portal-layout-guides.ts`（新增）、`components/PortalGridEditor.tsx`（新增）、`components/PortalLayoutStudio.tsx`、`app/globals.css`；测试 `tests/portal-layout-guides.test.ts`（新增）。

**Interfaces:** `type CanvasGuide = { axis: 'x' | 'y'; coordinate: number }`；`snapPortalPlacement(input: { device: PortalDevice; draft: PortalPlacement; peers: readonly PortalPlacement[]; handle: 'move' | 'east' | 'south' | 'southeast'; cellPx: { x: number; y: number } }): { placement: PortalPlacement; guides: CanvasGuide[] }`。`PortalGridEditor` 接受当前端、排布和草稿更新回调，不自行写盘。

- [ ] 先加失败测试：`snaps_to_quarter_center_and_peer_edges` 覆盖 25/50/75%、邻块边缘与中心；`resize_snaps_only_active_edges` 保持未拉动边不变；`rejects_snap_into_collision` 拒绝重叠，`releases_outside_threshold` 离开 8 CSS px 范围后不再显示参考线。
- [ ] 运行 `npm test -- tests/portal-layout-guides.test.ts`，验证预期失败。
- [ ] 实现就近参考线：在合法网格坐标内优先用最近候选，每轴最多显示一条；隐藏模块不参与。用 Pointer Events 处理鼠标/触屏，提供键盘移动和缩放控制，结束或取消拖动时清线。模块隐藏只移除当前端的排布引用；编辑入草稿、保存沿用任务 3 的入口，不改另一端。
- [ ] 重跑测试及类型检查；浏览器分别拖动和缩放桌面/手机模块，确认辅助线、碰撞限制、键盘和另一端保持不变；提交本任务文件。

### Task 5：Agent 生成可确认的同源布局提案

**Files:** `lib/ai-space-agent.ts`、`app/api/studio/ai/stream/route.ts`、`components/SpaceAiBar.tsx`、`components/PortalLayoutStudio.tsx`；测试 `tests/space-agent-layout.test.ts`（新增）。

**Interfaces:** `type SpaceAgentLayoutProposal = { targetDevice: PortalDevice; expected: PortalConfig; layouts: PortalLayouts }`；`buildSpaceAgentLayoutProposal(portal: PortalConfig, actions: readonly SpaceAgentAction[]): SpaceAgentLayoutProposal | null`。SSE 增加 `layout_proposal` 事件；动作 `set_device_layout` 携带 `device` 和该端排布；确认走普通模式同一个 `layoutEdit` 提交接口。

- [ ] 先加失败测试：`proposal_changes_only_target_device` 断言另一端相等；`mixed_actions_make_no_writes` 断言混合安装与布局动作整体拒绝；`proposal_cancel_does_not_save` 断言提案分支不调用应用器；`stale_proposal_conflicts` 断言确认过时提案不会改写新布局。
- [ ] 运行 `npm test -- tests/space-agent-layout.test.ts tests/portal.test.ts`，验证预期失败。
- [ ] 实现布局动作的解析与验证。现有双端布局作为明确的工作基线；旧空间引导先选预设，Explore 与个人全站外壳不开放该动作。布局动作必须有且只有一个明确目标端；在任何写入之前拦下混合动作，返回提案而不是调用 `applySpaceAgentPlan`。现有 stream route 在解析前会调用有副作用的 `loadEditablePortal`：把这里换成只读 manifest 解析，只有既有非布局动作实际应用时才进入可写路径。
- [ ] 复用工作室草稿显示目标端与受影响模块；确认前无写入，取消清草稿，确认后刷新工作室和首页。重跑本任务测试、全套 `npm test`、`npx --no-install tsc --noEmit` 和 `npm run build`；在隔离测试数据中以 `0.0.0.0` 启动并核对旧 Space 和双端预览，再提交本任务文件。

---
id: 023-m4-stage15-desktop-confirmed-trace
type: frontend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/desktop run typecheck"
  - "npm --prefix apps/desktop test"
  - "npm --prefix apps/desktop run test:electron"
---
# 施工单：里程碑 4 阶段 15 · 桌面端完整 E4 执行轨迹（本项目已确认方案）

## 1. 目标与立项快照
- **基线提交**：`main @ fc5c28f`（`apps/host/` `190/190` 零外部依赖；`apps/desktop/` 含 Stage 14 AI 对话台 `27/27` + `test:electron` 已合入）
- **核心设计依据（仅限 Daily 本项目，不升格全局 Skill）**：
  - 主理人已确认样貌参考：原型 `prototype/daily-workspace/field/source/src/trace.jsx`（位于 `ui-refine-workspace` 工作树）；
  - 规格与方法：[E4 轨迹与证据](../../product/specs/E4-trace-and-evidence.md) · [methodology.md §四 示例 A](../../product/methodology.md) · [DESIGN.md](../../../DESIGN.md)；
  - 真实后端数据契约：`apps/host/src/service/traces.ts`（`run`、`spans`、`artifacts`）。
- **要解决的问题**：将 `apps/desktop/src/Dock.tsx` 现有的 12 行简版轨迹占位升级为完整、可筛选、可缩放、键盘可达的 **E4 执行轨迹组件**，并保持脱敏安全桥接与零假数据。

## 2. 防造轮子调研闸门
- 直接复用已安装的 React 19、`lucide-react`、`react-resizable-panels` 与 `apps/host/` 既有 `GET /traces/:runId?projectId=...` 接口；**零新增外部 npm 依赖、零修改 `apps/host/`**。

## 3. 视觉与交互契约（仅本项目内生效）
- 概览顶条（`N 轮 · M 步 · 用时 X 秒` 可折叠时间轴 + 安全执行工具名）、步骤搜索与清空、全部轮次展开/收起、角色筛选胶囊与实时计数（`全部 / 用户 / 助手 / 工具 / 协作`）；
- 可交互时间轴瀑布图（时间刻度 + 泳道条 + 比例点击高亮联动筛选与当前步）；
- `react-resizable-panels` **`55% / 45%` 拖拽分栏**（容器 `<500px` 自动堆叠）：左侧按轮次折叠步骤列表（含空筛选恢复入口 `清除筛选`）；右侧吸顶步骤详情（角色、`第 N 步`、`复制记录`、`上一步`、`下一步`、`收起详情`、相对 `+start/+end`、真实 `span.detail.tabs` 多页签、剪贴板复制及拒绝兜底提示、`在对话中查看` 或诚实提示无关联对话消息）；
- 键盘闭环：`ArrowUp` / `ArrowDown` 在当前筛选结果内切步（跳过输入框/弹窗/菜单/滑块）；分层 `Esc` 先收起步骤详情并保留筛选、轮次折叠与列表滚动位置，再交由外层收起工作区；
- 空态诚实：未选择运行或无记录时显示干净引导，零虚构步骤与演示数据。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/desktop/`（`electron/transport.ts`、`src/trace/*`、`src/Dock.tsx` 仅替换轨迹组件、`src/main.tsx` 仅接通回跳回调，以及 `tests/`）；每个新增或修改文件 **≤ 300 行**。
- **绝对禁区**：严禁改造 `src/Meeting.tsx`、`src/Bots.tsx`、`src/Dock.tsx` 的 `Browser` / `Settings` 现有逻辑；严禁触碰 `apps/host/`、`prototype/`、`docs/`、`AGENTS.md`、`DESIGN.md` 或任何全局 Skill 目录；严禁 `git commit` / `git push`。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [ ] **`[安全/隐私]` 脱敏投影与项目隔离**：`electron/transport.ts` 放行完整轨迹字段时必须逐项经过 `projectResponse()` 脱敏过滤（凭据、路径、`stderr` 等绝不透出到渲染层），且 `adapter` 严格白名单。
- [ ] **`[UI/状态真实性]` 零假数据与真实回跳**：未选中运行或无记录绝不展示模拟步骤；步骤无关联对话消息时诚实提示，绝不误跳相似消息；复制失败必须给出人工提示。
- [ ] **`[UI]` 零工程黑话**：所有可见文案与报错提示说人话，单文件 `<= 300` 行，无空 `catch {}`。

## 6. 验收清单与分级证据
1. **安全 `/traces/` 投影扩展（`electron/transport.ts`）**：放行真实 `run`（`runId/status/adapter/startMs/endMs`）与 `spans`（`id/stepId/roundIndex/stepIndex/role/lane/title/status/startMs/endMs/messageId/detail`），全程脱敏且 `adapter` 白名单化。
2. **完整 E4 执行轨迹组件（`apps/desktop/src/trace/`）**：概览统计、角色筛选、搜索、瀑布图、`55% / 45%` 拖拽分栏（窄容器 `<500px` 堆叠）、吸顶详情与多页签、键盘上下键/`Esc` 分层退出保留筛选与滚动位置、复制反馈与兜底。
3. **测试与零回归（`apps/desktop/tests/trace-ui.test.ts` + 原有回归）**：覆盖 `/traces/` 脱敏投影、空态、真实回环运行轨迹交互（筛选/搜索/瀑布点击/分栏详情/页签/键盘/滚动保留/复制兜底），确认 `Meeting.tsx`/`Bots.tsx` 零改动，原有 `27/27` 与 `test:electron` 全绿。
- [ ] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [ ] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
（待主控在宿主机门禁完成后回填）

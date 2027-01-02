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
- [x] **`[安全/隐私]` 脱敏投影与项目隔离**：`electron/transport.ts` 放行完整轨迹字段时必须逐项经过 `projectResponse()` 脱敏过滤（凭据、路径、`stderr` 等绝不透出到渲染层），且 `adapter` 严格白名单。
- [x] **`[UI/状态真实性]` 零假数据与真实回跳**：未选中运行或无记录绝不展示模拟步骤；步骤无关联对话消息时诚实提示，绝不误跳相似消息；复制失败必须给出人工提示。
- [x] **`[UI]` 零工程黑话**：所有可见文案与报错提示说人话，单文件 `<= 300` 行，无空 `catch {}`。

## 6. 验收清单与分级证据
1. **安全 `/traces/` 投影扩展（`electron/transport.ts`）**：放行真实 `run`（`runId/status/adapter/startMs/endMs`）与 `spans`（`id/stepId/roundIndex/stepIndex/role/lane/title/status/startMs/endMs/messageId/detail`），全程脱敏且 `adapter` 白名单化。
2. **完整 E4 执行轨迹组件（`apps/desktop/src/trace/`）**：概览统计、角色筛选、搜索、瀑布图、`55% / 45%` 拖拽分栏（窄容器 `<500px` 堆叠）、吸顶详情与多页签、键盘上下键/`Esc` 分层退出保留筛选与滚动位置、复制反馈与兜底。
3. **测试与零回归（`apps/desktop/tests/trace-ui.test.ts` + 原有回归）**：覆盖 `/traces/` 脱敏投影、空态、真实回环运行轨迹交互（筛选/搜索/瀑布点击/分栏详情/页签/键盘/滚动保留/复制兜底），确认 `Meeting.tsx`/`Bots.tsx` 零改动，原有 `27/27` 与 `test:electron` 全绿。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- **功能提交**：`b8ed416a2bd5caa774012bbf6debc68e14e79c66`（分支 `weitongxucc-dev/023-m4-stage15-desktop-confirmed-trace`，9 文件 `+833 / -24`，全部 `<= 300` 行）
- **合并提交**：`ef41500a57c393268c02f0fbb4aba45cbc9ae493`（`merge --no-ff` 合入 `main`）
- **跨家族 QA 闭环（Tab 2 Claude 绝对只读）**：
  - 首轮（`msg_21b254266da0`）：**`BLOCK`**（产品设计合理性 `PASS`、用户体验 `PASS`；仅 `P1-1` `transport.ts:82` `traceText()` 正则漏放 `HTTP/1.1 500 Internal Server Error` 等写法，并附 `P2-1` 正常中文量词误杀、`P2-3` 跨讨论回跳竞态、`P2-4` 主区方向键被截走）。
  - Fix 1（`msg_951fd8b25c15`）：修复 `P1-1 / P2-1 / P2-3 / P2-4` 并新增 `apps/desktop/tests/trace-fix1.test.ts`（61L）与扩展 `apps/desktop/tests/trace-ui.test.ts`（295L），主控硬门禁 `task-2811` 全部 `exit 0`（`40 pass / 0 fail` + `test:electron` passed）。
  - 复核 Re-QA（`msg_b39f17ced3bf`）：**`PASS WITH NOTES`**（`P0: 0`、`P1: 0`；工程实现 `PASS WITH NOTES`｜功能完整性 `PASS`｜与 PRD 一致性 `PASS WITH NOTES`｜产品设计合理性 `PASS`｜用户体验 `PASS`；首轮 `P1-1 / P2-1 / P2-3 / P2-4` 全部核销；工作树确认零写入）。
- **合并后 `main` 全量硬门禁**：
  - `node scripts/check-governance.mjs`：`Governance check PASSED`（`exit 0`）
  - `npm --prefix apps/desktop run typecheck`：`exit 0`
  - `npm --prefix apps/desktop test`：`40 pass / 0 fail / 0 skipped`，`duration_ms 28940.627375`（`exit 0`）
  - `npm --prefix apps/desktop run test:electron`：`Electron bridge, project web sessions and host lifetime passed`（`exit 0`）
  - `apps/host/` 全量测试：`npm --prefix apps/host test` → `190 pass / 0 fail / 0 skipped`，`duration_ms 43614.803875`（`exit 0`；注：`apps/host/package.json` 无 `typecheck` 脚本，仅含 `test` 与 `start`）
- **遗留非阻断备注（已登记，不阻断本单）**：
  - `P2-1 / P2-2`：极少数非枚举诊断写法残差（如“错误码为 500”“接口调用失败 503”、无空格 `API500`）及继承的 `projectResponse()` `%5C`/中文标签凭据边界。
  - `P2-5`（跨阶段）：真实 `apps/host/` 尚未将 `agent_messages.messageId` 抄入 `conversation_messages.messageId`，“在对话中查看”在生产数据下会如实提示找不到原消息（测试通过隔离临时库验证精确匹配路径）。
  - `P2-6`（跨阶段）：`appendStep` 当前固定 `roundIndex=1`，`run.status` 尚未在轨迹头展示进行中/暂停标签。

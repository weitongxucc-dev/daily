---
id: 013-m4-stage5-board-home-meeting-host
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 5 · 统一 4 列看板、`Fdeer` 零模型首页控盘与快捷会议宿主核心

## 1. 目标与立项快照
- **基线提交**：`main @ 5894f15`（已合入阶段 1 `009`、阶段 2 `010`、阶段 3 `011`、阶段 4 `012` 后端底座）
- **关联产品规格**：[ADR-005 §2.6/§2.7](../../decisions/005-v1-core-tech-architecture.md) · [F1–F4 快捷会议与 ASR](../../product/specs/F1-F4-quick-meeting-and-asr.md) · [B3-dispatch-and-acceptance.md](../../product/specs/B3-dispatch-and-acceptance.md) · [D1–D5 / K3](../../product/specs/D1-D5-K3-inbox-approval-reconciliation.md) · [008-exp-p0-7-board-control.md](../archive/008-exp-p0-7-board-control.md) · [012-m4-stage4-dual-bot-collab-cost.md](../archive/012-m4-stage4-dual-bot-collab-cost.md)
- **要解决的问题**：在不触碰 UI 的前提下，通过 `v5` 迁移将已验证的 `P0-7`（统一 4 列看板、三点依赖校验与 `Fdeer` 零 LLM 首页控盘聚合）和 `F1–F4` 快捷会议宿主核心（双轨原音段、半句 `pending_review`、批次副驾驶、双时间幂等转办与归档保护）合入 `apps/host/`，并收口 `012` 备注 1、2。

## 2. 防造轮子调研闸门
- 直接复用 **Node 22 原生 `node:sqlite`（WAL + `busy_timeout=5000` + 外键）**、已归档实验 `008`（`P0-7`）与 `003`（`P0-6`）的契约及现有 `apps/host/` 服务；**零新增外部 npm 依赖**。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 核心服务与仅回环 HTTP API，不涉及任何前端 UI 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码文件控制在 300 行以内，可按需拆分 `src/routes/*.ts`；零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**发起真实付费模型调用或读取用户真实凭据。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[后端]` 单一 `work_items` 权威与状态真实性**：看板、Bot 队列、`Fdeer` 首页控盘严格同源投影；`ready` 态会议零落盘；已归档会议严格只读；`self` 任务绝不拉起 Bot；停用 Bot（如关闭紫烟）绝不自动重新启用。
- [x] **`[AI]` 禁逐句调模型与禁正则硬解语义**：会中副驾驶按批次窗口通过可注入结构化评审契约研判（仅只读当前项目 `confirmed` 事实），零正则硬分类自然语言；`pending_review` 半句严禁进入共识/行动提取。
- [x] **`[后端]` 幂等转办、跨项目隔离与零空 `catch {}`**：`meeting_task_links` 以 `(meetingId, utteranceId, actionIndex)` 唯一约束且独立于 `classification`；编辑原话绝不静默覆盖 `confirmed_snapshot`；未归属会议跨新建/切换项目仍可访问；测试临时库统一放 `os.tmpdir()` 并清理。

## 6. 验收清单与分级证据
1. **`v5` 事务性迁移（`src/db/v5.sql` + `src/db/index.ts`）与 `012` 备注 1、2 收口**：
   - 支持 `v1/v2/v3/v4 → v5` 事务升级，逐字节拒开 `> 5`。
   - 新增 `work_item_dependencies`（含可选 `required_artifact_id / required_artifact_version`）、`work_item_transitions`（不可变审计触发器）、`work_items.needs_independent_review` 支撑列，以及快捷会议表：`meetings`、`audio_segments`、`utterances`、`meeting_task_links`（唯一键 `(meetingId, utteranceId, actionIndex)`、不可变 `confirmed_snapshot / snapshot_due_at / snapshot_feedback_at`）。
   - 收口 `012` 备注 1：`src/mcp/daily-graph.ts` 审计写连接设 `PRAGMA foreign_keys=ON`。
   - 收口 `012` 备注 2：`src/mcp/agent-mail.ts` `daily.read_inbox` 改用 `transaction(db, ..., 'read')`。
2. **统一 4 列看板与三点依赖校验（`src/service/board.ts`）**：
   - 基于单一 `work_items` 权威投影 4 列（`queued / active / review / done`），区分 `needsHumanDecision` 与 `needsIndependentReview`；支持单项目与多项目（3 项目并发）视图。
   - **三点依赖校验**（安排 / 启动 / 验收）绑定上游成果版本；上游重开或成果版本升级后立即阻断下游启动/验收。
   - 完整人工拍板状态流转覆盖 `changed / failed / rejected / disputed / permission`，不可变写入 `work_item_transitions`。
   - 角色隔离：`self` 项绝不拉起 Bot；停用审查/执行 Bot 时保留 `queued` / `needsIndependentReview`，严禁自动启用。
3. **`Fdeer` 零模型首页控盘聚合（`src/service/home.ts`）**：
   - 严格 **`0` LLM / `0` adapter 调用**，确定性快速聚合仅浮出 5 类真正需人拍板事项：① 审批/预算/权限请求；② `unknown` 外部写入待人工对账；③ 待审成长提案；④ 升级/冲突/失败/退回/变更阻断；⑤ 到期或待确认行动/交付。
   - 输出分组/优先级与降噪统计（过滤安静推进中噪音），单项目查询强制 `projectId` 围栏，全局控盘逐项显式携带 `projectId`。
4. **快捷会议双轨采音、增量转写、批次副驾驶与幂等转办（`src/service/meeting.ts`）**：
   - **状态真实性**：`ready` 零 DB 写入（仅在开始采音或写入有效手记/手动发言时创建 `meetingId`）；`archived` 严格只读（禁止恢复录音）；支持 `projectId=null` 未归属会议跨新建/切换项目持久化及归档时显式归属。
   - **双轨 `AudioSegment`**：`mic | system`、`sha256`、`transcription_state (pending|done|failed)`；单段 ASR 失败保留原音段不丢失。
   - **`Utterance` 生命周期**：`interim | final | pending_review`（断连/暂停半句标 `pending_review`，严禁进入共识/行动提取）；手动修订保留 `edited_from` 且不静默覆盖关联任务的 `confirmed_snapshot`，返回未同步差异提示。
   - **批次副驾驶研判**：可注入结构化评审契约（禁逐句调模型、禁正则 NL 分类）；仅只读挂载当前项目 `confirmed` 事实/图谱（严禁 `draft` 与跨客户）；无实质风险保持安静；`mention_only` 模式仅 `@Bot` 触发响应。
   - **双时间幂等转办（`promoteAction`）**：按 `(meetingId, utteranceId, actionIndex)` 幂等创建/返回唯一 `work_items` + `meeting_task_links`（独立于 `classification`），同时固化绝对 `dueAt` 与 `feedbackAt`；重复调用或来回改分类绝不重复建任务。
   - **归档 / 改名 / 删除不变量**：纪要写入失败保留原音与逐字稿供重试；改名更新唯一主标题；删除保留任务内 `confirmed_snapshot` 并标来源已移除。
5. **模块化仅回环 HTTP 路由（`src/server.ts` + `src/routes/*.ts`，单文件 ≤ 300 行）**：
   - 拆分路由模块确保 `src/server.ts` 与所有新增文件均 ≤ 300 行。
   - 新增 `127.0.0.1`-only 路由：`GET /home/control-room`、`GET /projects/:id/board`、`POST /work-items/:id/dependencies`、`POST /work-items/:id/decide`、`GET/POST /meetings`、`POST /meetings/:id/segments`、`POST /meetings/:id/utterances`、`PATCH /meetings/:id/utterances/:uid`、`POST /meetings/:id/review-batch`、`POST /meetings/:id/actions`、`POST /meetings/:id/archive`、`PATCH /meetings/:id`、`DELETE /meetings/:id`。
6. **四路径闭环测试（`tests/`）**：
   - `v1/v2/v3/v4 → v5` 事务升级、`> 5` 逐字节拒开，及 `012` 备注 1、2 回归验证；
   - 3 项目 36 项并发 + 5 类并发故障 + `Fdeer` 0-LLM 首页精准度（`FP=0 / FN=0`）+ 三点依赖与上游重开阻断 + 停用 Bot 不自动启用；
   - 快捷会议全生命周期（`ready` 零写、双轨原音、断连 `pending_review`、批次副驾驶仅读当前项目 `confirmed`、`00:58` 双时间幂等转办与改分类不重单、修订差异提示、纪要写失败保留原音重试、未归属跨项目归档保留、改名/删除快照保真）；
   - 全部新增仅回环 HTTP 路由实测。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/013-m4-stage5-board-home-meeting-host @ a69d825dbdde95b87adff3f0a809693006b85d7a`（20 个文件严格限定在 `apps/host/`：`10 M + 10 ??`，共 2476 行，单文件最大 `246` 行 `src/service/meeting.ts`，`src/server.ts` `226` 行，零新增外部 npm 依赖），已合并至 `main @ ca9480cd30f2083c9ce035aae9dda5575b6247f6`。
- **宿主机硬门禁与合并后复验**（均 `exit 0`）：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `git diff --check` → `exit 0`
  - `npm --prefix apps/host test` → **`83 pass / 0 fail / 0 cancelled / 0 skipped`**（合并后复测耗时 `9987.090042ms`；3 项目 36 项命中 5 项、`FP=0 FN=0`、降噪 `86.11%`、首页零模型零适配器）
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_936c8e6b47b5` / `taskId=task_e8bfa1896398`（`msg_6f9468f07397`），零写入核验 `20/20`，裁决：**`PASS WITH NOTES`**（5/5 维度全 `PASS`，`0 BLOCK`）。
- **非阻断备注登记**：
  1. `src/service/meeting.ts:188-194` 未归属会议若已存在项目 `P` 的 `meeting_task_links` 且归档未传 `targetProjectId`，会导致已归档会议不在 `P` 列表可见（已排入 `014` 收口）；
  2. `src/service/board.ts:48-50` `work_items.status = 'cancelled'` 落在 `active` 列（已排入 `014` 移入 `done` 并保留 `cancelled` 状态）；
  3. `src/service/copilot.ts:33-34` 副驾驶仅读 `confirmed_fact` 未含 `frozen_decision`（保守侧收窄，后续按需放开）；
  4. 已归档会议仍允许改主标题与删除（与 `F1–F4 §3` 对齐），所有录音/转写/转办写操作均返回 `ARCHIVED`。
- **未验收边界**：纯后端无 UI/浏览器端到端验收；未接真实设备双轨采音、本机离线 ASR 或付费模型调用。

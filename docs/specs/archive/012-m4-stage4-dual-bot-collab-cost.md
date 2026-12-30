---
id: 012-m4-stage4-dual-bot-collab-cost
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 4 · 双 Bot 零传话协作、独立复核、四口径成本账本与 `0 Token` 监听

## 1. 目标与立项快照
- **基线提交**：`main @ 9a5d017`（已合入阶段 1 `009`、阶段 2 `010`、阶段 3 `011` 后端底座）
- **关联产品规格**：[ADR-005 §2.3/§2.5](../../decisions/005-v1-core-tech-architecture.md) · [data-and-api.md §4.1](../../data-and-api.md) · [B-C-multi-bot-orchestration.md](../../product/specs/B-C-multi-bot-orchestration.md) · [B3-dispatch-and-acceptance.md](../../product/specs/B3-dispatch-and-acceptance.md) · [002-exp-p0-1-dual-agent.md](../archive/002-exp-p0-1-dual-agent.md) · [006-exp-p0-2-token-economics.md](../archive/006-exp-p0-2-token-economics.md)
- **要解决的问题**：在不触碰 UI 的前提下，通过 `v4` 迁移将已验证的 `P0-1`（双 Agent 零传话 `AgentMail` MCP 与 `B6` 七护栏）和 `P0-2`（四口径成本账本与 `0 Token` 事件监听）产品化合入 `apps/host/`，补齐结构化独立复核、租约心跳续期与 `010/011` 质检登记的小项收口。

## 2. 防造轮子调研闸门
- 直接复用 **Node 22 原生 `node:sqlite`（WAL + `busy_timeout=5000` + 外键）**、已归档实验 `002` 与 `006` 的确定性契约；**零新增外部 npm 依赖**。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 核心服务与 stdio MCP，不涉及任何前端 UI 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码文件控制在 300 行以内，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**发起真实付费模型调用或读取用户真实凭据。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[AI]` `B6` 七护栏零缺位与禁正则硬解**：严格拦截跨项目互问、`hopCount > 2`、双向交叉死锁与纯状态回复无效唤醒；无证据口头答复必标 `unverified_peer_note`；独立复核严禁自批，采用结构化枚举（`verified|conflict|insufficient|uncovered`）fail-closed。
- [x] **`[AI]` 四口径真实记账与 `unknown` 保真**：区分 `subscription / api_actual / estimated / local`，缺失或混合未知金额一律保留 `null`（`unknown`），严禁填 `0` 冒充免费；成本写失败整事务回滚。
- [x] **`[后端]` `0 Token` 监听单次唤醒与零空 `catch {}`**：`EventWatcher` 等待期模型调用严格为 `0`，双连接并发仅唤醒一次，断连结算 `unknown`；测试临时库统一放 `os.tmpdir()` 并清理。

## 6. 验收清单与分级证据
1. **`v4` 事务性迁移与 `busy_timeout`（`src/db/v4.sql` + `src/db/index.ts` + `src/mcp/daily-graph.ts`）**：兼容 `v1/v2/v3` 升级至 `v4`，逐字节拒开 `> 4`；SQLite 连接统一设 `PRAGMA busy_timeout = 5000`；扩展 `agent_messages`、`reviews`（含 `CHECK(reviewer_id <> author_bot_id)`）并新增 `cost_ledger`、`event_watchers`。
2. **`AgentMail` 零传话协作与 stdio MCP（`src/service/collab.ts` + `src/mcp/agent-mail.ts`）**：完整落实 `B6` 七项具名护栏（`projectId` 围栏、`hopCount<=2` 升级、`unverified_peer_note`、`E4` 轨迹、`origin_ref` 透传、双向死锁检测、`status_only` 静默）；真实 stdio JSON-RPC 绑定启动参数 `(db, projectId, botId)`，schema 禁传 `projectId / fromBotId`。
3. **结构化独立复核（`src/service/review.ts`）**：作者禁自批（服务层 + SQLite CHECK）；`checks[]` 含任意 `conflict / insufficient / uncovered` 即 fail-closed 拒批；保留跨返工历史。
4. **四口径成本账本与 `0 Token` 事件监听（`src/service/economics.ts` + `src/service/watcher.ts`）**：
   - 四口径分离、`unknown`（`null`）保真、`costPerAcceptedResult`（含失败/返工/中止成本 ÷ 合格产出数；存在未知或 0 合格时返回 `unknown`）、写失败回滚；
   - `EventWatcher`：`0` 模型调用等待、双连接 `BEGIN IMMEDIATE` 单次唤醒、支持 `client_reply / pr_ci / post_launch_metric` 与 `failure / decision` 策略、断连置 `unknown`、跨重开持久化。
5. **租约心跳 + `010/011` 收口 + 回环 HTTP API（`src/service/scheduler.ts` + `src/service/growth.ts` + `src/server.ts`）**：
   - 新增 `renewLease(runId, fencingToken, ttlMs?)` 心跳与可配置 `leaseTtlMs`（收口 `010` 备注 2）；
   - `growth.ts` 订单正则要求含数字避免误拦 `cross-project`、`server.ts` 空 `tags=` 视作无筛选（收口 `011` 备注 1、4）；
   - 保持 `127.0.0.1`-only，新增 `/projects/:id/messages`、`/projects/:id/reviews`、`/projects/:id/economics`、`/projects/:id/watchers`、`/watchers/:id/evaluate`、`/runs/:id/heartbeat`。
6. **四路径闭环测试（`tests/`）**：覆盖 `v3→v4` 迁移与 `>4` 拒开、`B6` 七护栏与 stdio `agent-mail` MCP 隔离、独立复核 fail-closed、四口径账本与 `unknown` 保真及回滚、`EventWatcher` 双连接单次唤醒与断连 `unknown`、租约心跳防过期、`cross-project` 非误拦、空 `tags=` 与全部新 HTTP 路由。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/012-m4-stage4-dual-bot-collab-cost @ b7cdef7e54d0315bf97dd6a55f80d04298abc118`（21 个文件严格限定在 `apps/host/`：`10 M + 11 ??`，共 2279 行，单文件最大 `214` 行 `src/server.ts`，零新增外部 npm 依赖），已合并至 `main @ 5894f15cb7a5c98a985de75e201519b31d91066b`。
- **宿主机硬门禁与合并后复验**（均 `exit 0`）：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `git diff --check` → `exit 0`
  - `npm --prefix apps/host test` → **`70 pass / 0 fail / 0 cancelled / 0 skipped`**（合并后复测耗时 `4170.613208ms`）
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_40bd481f266d` / `taskId=task_0b2eee981dc8`（`msg_b492ff8e3211`），零写入核验 `21/21`，裁决：**`PASS WITH NOTES`**（工程实现 / 功能完整性 / 与 PRD 一致性均 `PASS WITH NOTES`；产品设计合理性 / 用户体验 `N/A` 纯后端）。
- **非阻断备注登记**：
  1. `mcp/daily-graph.ts:14-15` 审计写连接补 `PRAGMA foreign_keys=ON`（已排入 `013` 收口）；
  2. `mcp/agent-mail.ts:46` `daily.read_inbox` 改用只读事务 `'read'`（已排入 `013` 收口）；
  3. `service/collab.ts:83-96` 跨 run 无父节点 `DEADLOCK` 仅阻断不升级原线程，待后续阶段补显式升级结案接口；
  4. `service/economics.ts:26-34` 零产出步中止/失败 run 保持项目 `totalCents`/`costPerAcceptedResult` 为 `null`（保守防误计免费），长周期项目后续按需补对账结案策略；
  5. `service/review.ts:33-34` `verified` 仅校验 `evidenceRefs` 非空，后续按需接入项目内存在性校验；
  6. `db/v4.sql:23` 重建 `reviews` 可按需补充 `CHECK(json_valid(checks))`；
  7. `server.ts:208` 沿用前序 API 返回 `code + userMessage` 模式（不涉新 UI 文案）。
- **未验收边界**：纯后端无 UI/浏览器验收；未接真实外部事件源、真实网络断连、真实供应商计费或双模型实机协作；双连接单次唤醒测试使用同进程多线程双连接（非双 OS 进程）。

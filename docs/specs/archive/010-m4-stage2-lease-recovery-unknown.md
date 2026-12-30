---
id: 010-m4-stage2-lease-recovery-unknown
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 2 · 路线 A 租约、暂停恢复、休眠自愈与 `unknown` 对账

## 1. 目标与立项快照
- **基线提交**：`main @ 851647d`（已合入 [009-m4-stage1-daily-host-core.md](../archive/009-m4-stage1-daily-host-core.md) 阶段 1 核心底座）
- **关联产品规格**：[ADR-005](../../decisions/005-v1-core-tech-architecture.md) · [data-and-api.md](../../data-and-api.md) · [D1-D5-K3-inbox-approval-reconciliation.md](../../product/specs/D1-D5-K3-inbox-approval-reconciliation.md) · [004-exp-p0-4-scheduler-recovery.md](../archive/004-exp-p0-4-scheduler-recovery.md)
- **要解决的问题**：在不触碰 UI 的前提下，将 `P0-4` 胜出的**路线 A（单步租约 + 单调 `fencingToken` + 单步预算熔断 + 本机 SQLite WAL）**正式产品化合入 `apps/host/`，同步收口 `009` Tab 2 质检登记的全部基础设施改进项（顺序增量迁移 `v1→v2`、中文 FTS5 `trigram`、状态枚举归一化、异步运行与取消/暂停/恢复 HTTP 接口、`unknown` 外部写入零重放人工对账）。

## 2. 防造轮子调研闸门
- **能否直接通过现成 MCP / Skill / Tool 联动解决？** 不可单独依赖外部 MCP；跨崩溃租约围栏、写前意图账本与休眠恢复属于 Daily 宿主核心不变量。
- **能否直接嵌入成熟开源组件或沿用成熟设计解决？**
  - 直接复用 **Node 22 原生 `node:sqlite`（WAL + FTS5 `trigram` + 外键）**、**`004` 实验验证胜出的路线 A 契约**，**零新增外部 npm 依赖**。
- **若必须自建，为何只能自建？** 需保证 `unknown` 跨系统写入绝不自动重放、迟到结果绝不覆写新租约、且恢复后永不自动唤醒已暂停任务。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 核心服务，不涉及任何前端 UI 改动（UI 线另行讨论）。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码文件控制在 300 行以内，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**读取用户真实凭据或发起真实外部写入。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[后端]` 写前意图落盘与 `unknown` 零自动重放**：跨系统外部写入前必须提交 `tool_attempts(status='pending', idempotency_key, fencing_token, payload_digest)`；超时/断连/崩溃恢复一律结算为 `unknown`，严禁自动重放，仅允许人工显式对账（`confirmed_applied` / `confirmed_not_applied`）。
- [x] **`[后端]` 排他租约与迟到结果围栏**：同一 `WorkItem` 同时仅允许一个活跃执行租约；过期或被取代的旧 `fencing_token` 写入必须硬拒绝；非配合适配器暂停后继续 `emit` 必须收口为暂停回执（禁报假 500）。
- [x] **`[后端]` 零空 `catch {}` 与增量迁移安全**：迁移 `v1→v2` 须在事务内执行并兼容既有 `v1` 数据库；遇未知未来版本 `> LATEST_VERSION` 必须拒开库且不损坏原文件；测试临时库统一放 `os.tmpdir()` 并清理。

## 6. 验收清单与分级证据
1. **增量迁移执行器与 `009` 基础设施收口（`src/db/` + `package.json`）**：
   - `package.json` 补 `"engines": { "node": ">=22.16.0" }`；
   - `src/db/` 支持事务性顺序增量迁移（`v1 → v2`），保留对未来未知版本 `> LATEST_VERSION` 的硬拒绝；
   - `v2` 增量迁移补齐：`runs` 租约与检查点列（`fencing_token / lease_owner / lease_expires_at / checkpoint_step / pause_reason / resumed_from_run_id`）；`tool_attempts` 意图与对账列（`action_kind / target_system / payload_digest / fencing_token / reconciled_by / reconciled_at / reconcile_note` + `UNIQUE(project_id, idempotency_key)`）；`work_items_fts` 改 `tokenize='trigram'` 支撑中文子串检索并实测增删改触发器；`work_items` 看板状态枚举归一化（`todo | in_progress | review | done`）与执行子态分离。
2. **路线 A 租约、`fencingToken`、检查点暂停与续跑（`src/service/scheduler.ts` + `runner.ts`）**：
   - 单 `WorkItem` 排他租约与单调 `fencing_token`；过期/旧 token 写入硬拒绝；
   - 显式 `pauseRun` / `resumeRun` 从上次已提交 `checkpoint_step` 续跑，不重跑已完成步骤；
   - 单步预算检查命中后保留已完成步骤/产物并暂停，追加预算后需显式 `resumeRun`（严禁放宽自动唤醒）；
   - 非配合适配器暂停后继续 `emit` 收口为暂停回执（不再抛 500）。
3. **休眠 / 崩溃恢复与 `unknown` 人工对账（`src/service/recovery.ts` + `reconcile.ts`）**：
   - `recoverOnStartup(nowMs)`：过期活跃租约回收为 `paused`（`lease_expired_recovered`），在途 `pending` 外部写入置 `unknown`，绝不自动重放；
   - `executeExternalAction` 写前落盘意图；模拟超时/断连丢回执后跨重开保持 `unknown` 并拦截同幂等键重复调用；
   - `reconcileToolAttempt` 支持 `confirmed_applied`（转 `succeeded`）与 `confirmed_not_applied`（转 `failed`，允许带新幂等键重新显式申请）。
4. **可控异步 HTTP API 与 UX 小修（`src/server.ts` + `src/settings/policy.ts` + `src/errors.ts`）**：
   - 保持 `127.0.0.1`-only 回环绑定；新增 `POST /work-items/:id/runs`（异步 `202`）、`POST /runs/:id/pause`、`POST /runs/:id/resume`、`POST /runs/:id/cancel`、`POST /host/recover`、`GET /tool-attempts`、`POST /tool-attempts/:id/reconcile`（保留既有同步 `/run` 兼容）；
   - `policy.ts` 区分显式同值覆盖与继承值（`isExplicitOverride`）；`INVALID_INPUT` 支持可选字段级大白话提示。
5. **四路径闭环测试（`tests/`）**：覆盖 `v1→v2` 迁移 + 中文 trigram 子串搜索 + 触发器、租约互斥 + 旧 token 拒绝 + 检查点续跑 + 单步预算熔断 + 非配合适配器围栏、休眠/重开恢复 + `unknown` 零重放 + 人工对账两分支、全部新增回环 HTTP 路由。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过（`ctx_6a7405d530a2`）且零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/010-m4-stage2-lease-recovery-unknown @ fb7128c`（`10 M + 8 ??`，源码单文件最大 `191` 行，零外部依赖），已合入 `main @ 6bb24df`。
- **宿主机硬门禁（均 `exit 0`）**：
  - `git diff --check` → `exit 0`
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `npm --prefix apps/host test` → **`41 pass / 0 fail / 0 skipped`**（耗时 `1712.85ms`）
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_6a7405d530a2`（`msg_67cd013ae90f`），零写入核验 `18/18`，5 维裁决：`工程实现=PASS WITH NOTES / 功能完整性=PASS WITH NOTES / 与PRD一致性=PASS WITH NOTES / 产品设计合理性=PASS WITH NOTES / 用户体验=PASS WITH NOTES / 总裁决=PASS WITH NOTES`。
- **非阻断备注登记（责任人：阶段 3 [011](../active/011-m4-stage3-identity-graph-growth.md) 及阶段 4 接真实引擎前）**：
  1. `runner.ts:91-108`：陈旧 `runId` 调 `pauseRun` 改与 `cancelRun` 对齐抛 `STALE_LEASE`（转交 `011`）；
  2. `scheduler.ts:11,128-131`：接入真实模型引擎前补租约心跳或可配置 TTL（防单步思考超 60 秒误判过期）；
  3. 后续补：在途外部执行器随 pause/cancel 中止信号、对账后同步刷新步骤文本、收敛 `tool_attempts` 重复蛇形/驼峰字段、`board_status` 异常提示及 `core.test.ts:29` 排序断言。
- **未验收边界**：真实合盖休眠、断电、切网、真实外部写入、真实 CLI/模型引擎与 `apps/desktop/` UI 均留待后续阶段验收。

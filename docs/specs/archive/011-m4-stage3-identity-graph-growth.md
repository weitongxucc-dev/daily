---
id: 011-m4-stage3-identity-graph-growth
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 3 · 长期身份、双时态事实、只读图谱 MCP 与脱敏成长经验

## 1. 目标与立项快照
- **基线提交**：`main @ 6bb24df`（已合入阶段 1 `009` 与阶段 2 `010` 后端底座）
- **关联产品规格**：[ADR-005 §2.4](../../decisions/005-v1-core-tech-architecture.md) · [data-and-api.md §4.1](../../data-and-api.md) · [A-K1-K2-bots-memory-plugins.md](../../product/specs/A-K1-K2-bots-memory-plugins.md) · [G3-G5-org-and-process-graph.md](../../product/specs/G3-G5-org-and-process-graph.md) · [005-exp-p0-3-bitemporal-isolation.md](../archive/005-exp-p0-3-bitemporal-isolation.md)
- **要解决的问题**：在不触碰 UI 的前提下，通过 `v3` 事务性迁移将已验证的 `P0-3` 双时态图谱与宿主绑定只读 `daily_graph` MCP 正式产品化合入 `apps/host/`，补齐 Bot 长期身份/SOUL 版本回滚/单真值队列、双层脱敏成长提案与资产库，以及第三层认知记忆 `fail-open` 护栏（顺带收口 `010` 陈旧 `pauseRun` 对齐备注）。

## 2. 防造轮子调研闸门
- 直接复用 **Node 22 原生 `node:sqlite`（WAL + FTS5 + 外键）**、`005` 实验验证的双时态模型与 stdio `daily_graph` MCP 契约；**零新增外部 npm 依赖**。
- 第三层认知记忆仅定义可替换适配器契约（对齐开源 `Hindsight` MIT / `Mem0` Apache 2.0），强制包裹不可信数据定界符并实现超时 `fail-open`。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 核心服务与 stdio MCP，不涉及任何前端 UI 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码文件控制在 300 行以内，零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**读取用户真实凭据或使用真实客户数据。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[后端]` 严禁跨客户串读与 `draft` 泄漏**：`daily_graph` MCP 仅由宿主启动时绑定单一 `projectId`（schema 禁传 `projectId`），严格只返回 `confirmed` 条目；跨项目探测必须硬拒绝并记录被探测 `entityId / query` 审计日志（收口 `005` 备注）。
- [x] **`[后端]` 人工锁定防 AI 覆写与脱敏防重提**：`human_locked=1` 的事实/图谱节点与成长资产禁止 AI 静默覆盖；成长提案脱敏未通过严禁批准为跨项目资产，被驳回内容记入指纹拉黑防换名重提。
- [x] **`[AI/后端]` 零正则硬解语义、零空 `catch {}`、状态真实性**：变更传播仅基于显式图谱边与实体 ID；第三层记忆超时/抛错必须 `fail-open` 不卡主流程；测试临时库统一放 `os.tmpdir()` 并清理。

## 6. 验收清单与分级证据
1. **`v3` 事务性迁移（`src/db/v3.sql` + `src/db/index.ts`）**：兼容已填充的 `v1/v2` 库平滑升至 `v3`，拒开未来未知版本 `> 3`；新增 `bot_soul_versions`、`bot_growth_proposals`、`bot_growth_assets`、`fact_overview_blocks`、`graph_entities`、`graph_edges`、`change_impact_links`、`graph_audit_log`。
2. **长期身份、SOUL 版本与单真值队列（`src/service/identity.ts`）**：修改 Bot 名称/岗位/引擎不丢 `bot_id`、SOUL 历史、成长资产与过往运行；SOUL 编辑追加版本、回滚生成新版本；`getBotQueue(botId, projectId)` 直接投影自 `work_items + runs`（严禁另建队列副本表）。
3. **双层脱敏成长管线（`src/service/growth.ts`）**：扫描来源项目实体/干系人/项目名及结构化敏感标识（邮箱、长数字 ID、订单号等）；`blocked` 禁批准；驳回记指纹防换名重提；批准生成 `cross_project_sanitized` 资产并支持 `human_locked / pause / archive / revoke` 与标签检索。
4. **双时态企业事实、精准影响传播、只读 `daily_graph` MCP 与记忆护栏（`src/service/graph.ts` + `src/service/memory.ts` + `src/mcp/daily-graph.ts`）**：
   - `FactOverviewBlock`：AI 仅可写前三级，`confirmed_fact / frozen_decision` 须人工确认，`human_locked` 拦覆写仅置 `conflict_pending`；
   - `GraphEntity / GraphEdge`：双时态 `(valid_from, recorded_at, valid_to, superseded_by)` 截面查询；`v1→v2` 仅标直接关联节点与工作项 `pending_review`，无关节点不变；
   - 宿主绑定 stdio `daily_graph` MCP：schema 禁传 `projectId`，仅返 `confirmed`，对抗注入与跨项目探测硬拒并落盘审计（含被探测 `entityId / query`）；
   - Layer-3 记忆适配器：超时/报错 `fail-open` + 不可信定界符包裹。
5. **回环 HTTP API 与 `010` 备注收口（`src/server.ts` + `src/service/runner.ts`）**：
   - 保持 `127.0.0.1`-only；新增 SOUL、Bot 队列、Growth 提案/资产、Facts、Graph 实体/截面/影响查询路由；
   - 对齐 `pauseRun`：对陈旧/非最新 `runId` 抛 `STALE_LEASE`（收口 `010` 备注 1）。
6. **四路径与隔离闭环测试（`tests/`）**：覆盖 `v1/v2→v3` 迁移、身份连续性与 SOUL 回滚、脱敏拦截/驳回防换名重提/锁定撤销、双时态截面与精准影响传播、真实 stdio `daily_graph` MCP 对抗与审计、记忆 `fail-open`、陈旧 `pauseRun` 拒绝及全部新 HTTP 路由。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过（`ctx_5a2654a4ac91`）且零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/011-m4-stage3-identity-graph-growth @ 4dc4403`（`6 M + 10 ??`，源码单文件最大 `212` 行，零外部依赖），已合入 `main @ 9a5d017`。
- **宿主机硬门禁（均 `exit 0`）**：
  - `git diff --check` → `exit 0`
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `npm --prefix apps/host test` → **`53 pass / 0 fail / 0 skipped`**（耗时 `2691.21ms`）
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_5a2654a4ac91`（`msg_b49f6dc28d22`），零写入核验 `16/16`，5 维裁决：`工程实现=PASS WITH NOTES / 功能完整性=PASS WITH NOTES / 与PRD一致性=PASS WITH NOTES / 产品设计合理性=PASS WITH NOTES / 用户体验=PASS WITH NOTES / 总裁决=PASS WITH NOTES`。
- **非阻断备注登记（责任人：阶段 4 [012](../active/012-m4-stage4-dual-bot-collab-cost.md) 及后续阶段）**：
  1. `mcp/daily-graph.ts:13` 等 SQLite 连接补 `PRAGMA busy_timeout = 5000`（转交 `012`）；
  2. `growth.ts:26` 订单正则须含数字避免误拦 `cross-project`，`server.ts:118` 空 `tags=` 视作无筛选（转交 `012`）；
  3. 后续按需补：`matches/root` 内部字段响应剥离、`change_impact_links` 确认流转接口与 HTTP 写边路由、`growth.ts:63` 校验 `bot.active`。
- **未验收边界**：真实模型/真实 CLI、外部记忆服务（Hindsight/Mem0/Nowledge Mem）、真实凭据/客户数据与 UI 均留待后续阶段验收。

---
id: 009-m4-stage1-daily-host-core
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 1 · `apps/host/`（`daily-host`）单 Bot 核心底座

## 1. 目标与立项快照
- **基线提交**：`main @ 23c4bc0`（已合入 `002–008` 全部 7/7 里程碑 2.5 前置实验）
- **关联产品规格**：[ADR-005](../../decisions/005-v1-core-tech-architecture.md) · [architecture.md](../../architecture.md) · [data-and-api.md](../../data-and-api.md) · [A-K1-K2-bots-memory-plugins.md](../../product/specs/A-K1-K2-bots-memory-plugins.md) · [B3-dispatch-and-acceptance.md](../../product/specs/B3-dispatch-and-acceptance.md) · [E4-trace-and-evidence.md](../../product/specs/E4-trace-and-evidence.md)
- **要解决的问题**：在不触碰 UI 的前提下，在 `apps/host/` 建立 Daily v1.0 单人本地优先常驻后台 `daily-host` 阶段 1 核心底座——单一 SQLite WAL/FTS5 **12 对象统一权威源**、**4 层 × 5 铁律设置控制面**、**只读本机 CLI 能力探测 + 单 Bot 执行适配器（含 `E4` 轨迹与 `self` 模式隔离）**，以及**仅绑定 `127.0.0.1` 的回环 HTTP API**。

## 2. 防造轮子调研闸门
- **能否直接通过现成 MCP / Skill / Tool 联动解决？** 不可单独靠外部 MCP 解决；12 核心业务对象权威、4 层设置铁律与本地进程/租约边界属于 Daily 不可替代的核心层。
- **能否直接嵌入成熟开源组件或沿用成熟设计解决？**
  - 直接复用 **Node 22 原生 `node:sqlite`（WAL + FTS5 + 外键）**、`node:http`、`node:test`、`--experimental-strip-types`，**零新增外部 npm 依赖**；
  - 复用已通过验证的 `experiments/p0-1` 到 `p0-7` 契约与 `ADR-005 §2.1–2.6` 架构定案；
  - **严禁自造通用 Agent Loop**：定义极薄 `HarnessAdapter` 接口 + 本机只读 CLI 能力探测（`claude`、`codex`、`pi`、`git`）+ 离线确定性 `ScriptedAdapter`（真实联网双模型会话联调留待阶段 4）。
- **若必须自建，为何只能自建？** 本模块承接 Daily 专属跨客户 `projectId` 隔离、`Fdeer` 常驻/停用不自动恢复、4 层×5 铁律运行生效与 `E4` 精确 `messageId` 锚点。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 核心服务，不涉及任何前端 UI 改动（UI 讨论另行推进）。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（建议模块结构：`package.json`、`src/db/`、`src/settings/`、`src/harness/`、`src/service/`、`src/server.ts`、`src/index.ts`、`tests/`，每个源码文件尽量控制在 300 行以内）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**读取用户真实凭据或发起任何联网付费模型调用。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[后端]` 零空 `catch {}` 与持久层写失败阻断**：数据库写入失败必须回滚并阻断成功回执，HTTP 错误体须区分内部错误码与面向用户的纯大白话 `userMessage`。
- [x] **`[后端]` 跨客户隔离与 `Fdeer` 铁律**：所有项目级查询强制 `projectId` 围栏（严禁串读或用空数组掩盖跨项目探测）；`Fdeer` 常驻不可停用/删除；已停用成员严禁自动恢复；隐藏状态与在岗状态分离。
- [x] **`[AI/后端]` 严禁正则硬解语义与猜下标锚点**：`E4` `TraceSpan` 缺失/失效 `messageId` 时显式报错「找不到原消息」，禁止按下标推算；测试临时库统一放 `os.tmpdir()` 并清理。

## 6. 验收清单与分级证据
1. **SQLite 12 对象权威底座 (`src/db/`)**：WAL + `PRAGMA foreign_keys = ON` + 版本化 `schema_migrations`，涵盖 `projects`、`bots`、`project_memberships`、`work_items`、`assignments`、`work_steps`、`runs`、`dependencies`、`agent_messages`、`artifacts`、`reviews`、`decisions`、`acceptances`、`tool_attempts`、`settings_overrides`、`trace_spans`；初始化出厂团队（`Fdeer` 常驻不可删停 + `知微/明远/行之/紫烟` 独立开关且不自动恢复）。
2. **4 层 × 5 铁律设置控制面 (`src/settings/`)**：`global → project → bot → task` 继承与来源标注（`全局默认 / 跟随项目 / 单独指定`），区分「恢复跟随」与「恢复默认」；授权四重交集、开工前多助手合算预算拦截（如 `25+25+15=65 > 60`）、修改全局不改写既有 `Run` 与已固定 Bot 绑定、收紧权限/预算立即暂停运行中任务而放宽不自动恢复；支持带显式 `version` 的只读快照导出/差异/恢复（未知版本拒绝覆写）。
3. **只读引擎探测与单 Bot 执行服务 (`src/harness/` + `src/service/`)**：纯净隔离环境探测本机 `claude` / `codex` / `pi` / `git`（不读凭据、不联网）；`self` 模式零 Bot / 零适配器启动；`single_bot` 校验在岗 + 入组 + 设置/预算前置后执行 `ScriptedAdapter`，落盘 `Assignment`、`Run`、`WorkStep`、`Artifact` 与真实 `ms` 时钟 `E4` `TraceSpan`。
4. **回环 HTTP API (`src/server.ts`)**：强制仅绑定 `127.0.0.1`（拒绝非回环地址），实现 `GET /health`、`GET/POST /projects`、`GET/POST/PATCH /bots`、`GET/PATCH /settings`、`POST /settings/snapshot`、`GET/POST /work-items`、`POST /work-items/:id/run`、`GET /traces/:runId`、`GET /engines/probe`。
5. **四路径闭环测试 (`tests/`)**：正常完成、反向核对（跨项目/停用/未入组/超预算/未知版本/非回环拒绝）、异常恢复（写失败回滚、适配器异常、`messageId` 缺失显式报错）、修改重开（收紧即停/放宽不乱跑、快照恢复、重启持久化读回）。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过（`ctx_2e345fea6bca`）且零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/009-m4-stage1-daily-host-core @ 46b1ee7`（16 个新增文件，单文件最大 `168` 行，零外部依赖），已合入 `main @ 851647d`。
- **宿主机硬门禁（均 `exit 0`）**：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `npm --prefix apps/host test` → **`20 pass / 0 fail / 0 skipped`**（耗时 `814.34ms`）
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_2e345fea6bca`（`msg_3ae8e1b28b52`），零写入核验 `16/16`，5 维裁决：`工程实现=PASS WITH NOTES / 功能完整性=PASS / 与PRD一致性=PASS WITH NOTES / 产品设计合理性=PASS / 用户体验=PASS WITH NOTES / 总裁决=PASS WITH NOTES`。
- **非阻断备注登记（已转交阶段 2 施工单 [010-m4-stage2-lease-recovery-unknown.md](../active/010-m4-stage2-lease-recovery-unknown.md) 及后续阶段）**：
  1. `db/index.ts` 升级为顺序增量迁移执行器（`v1→v2`）；`schema.sql:32` FTS5 改 `trigram` 支撑中文子串检索并补触发器测试；
  2. `package.json` 补 `"engines": { "node": ">=22.16.0" }`；
  3. `work_items` 归一化看板状态枚举（`todo|in_progress|review|done`）与执行子态分离；
  4. `runner.ts:146-161` 收口非配合适配器在暂停后 `emit` 为暂停回执，补异步启动/暂停/恢复/取消 HTTP 路由；
  5. `policy.ts:76-81` 区分显式同值覆盖与继承值（`isExplicitOverride`），`INVALID_INPUT` 增加字段级提示。
- **未验收边界**：尚未接入联网双模型会话、真实计费、CLI 登录态、真实 CLI 调用与 `apps/desktop/` UI。

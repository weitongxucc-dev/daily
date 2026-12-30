---
id: 014-m4-stage6-delivery-closure-factory-drill
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix apps/host test"
---
# 施工单：里程碑 4 阶段 6 · 6 层混合交付闭环、`#42/#44` 防撞车与 `BX-0681` 终极出厂演练

## 1. 目标与立项快照
- **基线提交**：`main @ f547b45` 上合并 `013` 后（已合入阶段 1–5 `009–013` 后端底座）
- **关联产品规格**：[ADR-005 §2.7/§2.8](../../decisions/005-v1-core-tech-architecture.md) · [H–I 验收与交付](../../product/specs/H-I-issues-acceptance-delivery.md) · [M–O 工程交付](../../product/specs/M-O-engineering-delivery.md) · [007-exp-p0-5-github-delivery.md](../archive/007-exp-p0-5-github-delivery.md) · [013-m4-stage5-board-home-meeting-host.md](../archive/013-m4-stage5-board-home-meeting-host.md)
- **要解决的问题**：在不触碰 UI 的前提下，通过 `v6` 迁移完成里程碑 4 最后一个后端阶段——将 `P0-5` 的 6 层混合交付门禁、真实本地 bare Git 仓 + 隔离 worktree `#42/#44` 防撞车、脱敏独立客户视图及 `gh` 只读探测产品化合入 `apps/host/`，收口 `013` 备注 1、2 与 `007` 备注 1–3，并用 `BX-0681` 脱敏案例跑通第一次、第二次与第三次（3 项目并发 + 5 类并发故障 + 零口头接手）连续出厂演练。

## 2. 防造轮子调研闸门
- 直接复用 **Node 22 原生 `node:sqlite`（WAL + `busy_timeout=5000` + 外键）**、本机 `git` CLI（bare 仓 + worktree）、本机 `gh` CLI（仅只读探测）及已归档实验 `007` 契约；**零新增外部 npm 依赖**。

## 3. OpenDesign 视觉契约
- 纯后端 `apps/host/` 核心服务与仅回环 HTTP API，不涉及任何前端 UI 改动。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `apps/host/`（每个源码文件控制在 300 行以内，可按需拆分 `src/routes/*.ts`；零新增外部 npm 依赖）。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、`experiments/`、`apps/desktop/`、根 `package.json`；**严禁** `git commit` / `git push`；**严禁**向真实远端 GitHub 写入、发起真实付费模型调用或读取用户真实凭据。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[工具]` 严禁跳过前层硬门禁**：6 层完成节点（`产出完成 → 任务验收 → 制品核验 → 正式生效 → 客户签收 → 业务改善`）前置未满足硬阻断后层；带 `return / env_blocked / needs_review` 条款、缺生效凭据或交接未齐备时严禁客户签收；签收后交付包冻结不可篡改。
- [x] **`[后端]` `unknown` 先落盘再执行 & 零重放**：本地 Git 推/合前先持久化 `unknown` 意图，超时/断连保持 `unknown` 待人工对账，严禁自动重放；客户签收与业务改善严格分离（签收绝不冒充已改善）。
- [x] **`[安全]` 独立客户视图零泄漏与临时目录清理**：导出视图严禁夹带内部轨迹、终端输出、diff、旁白追问、提示词、成本、Bot 内部讨论与本机绝对路径；全部测试临时库与 bare Git 仓放 `os.tmpdir()` 并清理，零空 `catch {}`。

## 6. 验收清单与分级证据
1. **`v6` 事务性迁移（`src/db/v6.sql` + `src/db/index.ts`）与 `013` 备注 1、2 收口**：
   - 支持 `v1–v5 → v6` 事务升级，逐字节拒开 `> 6`。
   - 新增交付表：`delivery_packages`（6 节点 `produced|accepted|verified|effective|signed|improved`、`signed` 后冻结不可改）、`delivery_items`（5 类交付形态：`online_software|offline_artifact|system_update|business_rule|policy_process`，逐件生效凭据）、`delivery_clauses`（`pass|return|env_blocked|needs_review` + 退回「先红后绿」复验轨迹）、`delivery_handovers`（角色交接清单）、`delivery_signatures`（不可变触发器；区分 `client_in_person|external_receipt` 与 `fde_recorded|internal_acceptance`，禁重复客户签收）、`delivery_outcomes`（6 态：`pending_observation|insufficient_evidence|worsened|unchanged|improved_below_target|improved_on_target`，与 `signed` 严格分离）。
   - 收口 `013` 备注 1：未归属会议若已存在项目 `P` 的 `meeting_task_links`，不传 `targetProjectId`（或不匹配 `P`）直接归档时必须拒绝或强制对齐 `P`，杜绝已派发任务会议从项目列表失踪。
   - 收口 `013` 备注 2：`src/service/board.ts` 将 `work_items.status = 'cancelled'` 移出 `active` 列，归入 `done` 列（保留 `cancelled` 状态字段可查）。
2. **6 层混合交付门禁与 `#42/#44` 防撞车（`src/service/delivery.ts`）**：
   - 存在 `return|env_blocked|needs_review` 条款、缺交付件凭据或交接未完成时硬阻断推进与客户签收。
   - 软件类交付件核验测试/合并凭据；非软件类（制度/离线制品/受控配置）核验对应域凭据（不强制 PR 合并）。
   - 上游 `#42` 重开或成果版本升级后，自动标下游 `#44` 与关联 AC 条款为 `needs_review` 并阻断签收；客户退回缺陷挂回 `#42` 修复，`#44` 执行**先红后绿**独立复验（禁两路并行改同一分支）。
   - 完整实现 6 态业务效果对账（`pending_observation / insufficient_evidence / worsened / unchanged / improved_below_target / improved_on_target`），严禁拿签收替代改善。
3. **本地 bare Git 交付集成与脱敏独立客户视图（`src/service/git-delivery.ts` + `src/service/portal.ts`）**：
   - 真实本地 bare Git 仓 + 双隔离 worktree（`#42` 与 `#44`），临时目录统一放 `os.tmpdir()` 并清理（收口 `007` 备注 1）。
   - 推/合前先持久化 `unknown` 意图，故障/超时结算 `unknown` 且零自动重放（收口 `007` 备注 2）。
   - `gh` 只读探测助手（仅帮助/版本只读，严禁远端写入）+ 纯只读脱敏独立客户视图导出（严格剥离内部轨迹、终端输出、改动对比、旁白追问、提示词、成本、Bot 内部对话与本机路径）。
4. **模块化仅回环 HTTP 路由（`src/routes/delivery.ts` + `src/server.ts`，单文件 ≤ 300 行）**：
   - 新增 `127.0.0.1`-only 路由：`GET/POST /projects/:id/deliveries`、`POST /deliveries/:id/proofs`、`POST /deliveries/:id/clauses`、`POST /deliveries/:id/handovers`、`POST /deliveries/:id/sign`、`POST /deliveries/:id/outcomes`、`POST /deliveries/:id/advance`、`GET /deliveries/:id/portal`、`GET /engines/gh-probe`。
5. **`BX-0681` 首次 + 第二次 + 第三次终极出厂连续演练（`tests/delivery.test.ts` + `tests/stage6-http.test.ts` + `tests/factory-drill.test.ts`）**：
   - `v1–v5 → v6` 迁移、`> 6` 逐字节拒开，及 `013` 备注 1、2 回归测试；
   - 首次交付（`v1` 因 `AC2` 退回 → `#42` 原责修复 → `#44` 先红后绿复验）→ 第二次交付（`v2` 5 类混合交付件逐件核验 → 客户本人签收冻结 → 6 态效果对账 + 客户视图零泄漏断言）；
   - 第三次终极出厂演练：3 个并发客户项目 + 多 Bot + 1 次需求变更 + 1 次执行失败 + 1 次客户退回 + 1 次审查失败 + 1 次休眠恢复 `unknown` 零重放 → `Fdeer` 0-LLM 首页精准浮出全部需人拍板事项（`FP=0 / FN=0`），零跨客户泄漏，且第二名 FDE 可凭完整可追溯记录零口头接手。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/014-m4-stage6-delivery-closure-factory-drill @ 9c5fe153162e99feb5632370760bbd916f4156b4`（18 个文件严格限定在 `apps/host/`：`8 M + 10 ??`，共 2804 行，单文件最大 `253` 行 `src/service/meeting.ts`，`src/server.ts` `230` 行，零新增外部 npm 依赖），已合并至 `main @ b1dfa5fb237a4cac1fe415fbf03e07322dabe801`。
- **宿主机硬门禁与合并后复验**（均 `exit 0`）：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `git diff --check` → `exit 0`
  - `npm --prefix apps/host test` → **`92 pass / 0 fail / 0 cancelled / 0 skipped`**（合并后复测耗时 `17592.859125ms`）
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_18274eb76bc0` / `taskId=task_8735328a3de7`（`msg_cf9372a8e543`），零写入核验 `18/18`，裁决：**`PASS WITH NOTES`**（工程实现 `PASS WITH NOTES`；功能完整性 / 与 PRD 一致性均 `PASS`；产品设计合理性 / 用户体验 `N/A` 纯后端）。
- **非阻断备注登记**：
  1. `v6.sql:8/12` `delivery_packages.stage` CHECK 含 `improved`，但库内保持 `signed`、`improved` 为读取时派生以保护冻结快照；
  2. `git-delivery.ts:82-90` 传输阶段任意本地错误均保守结算为 `unknown` 待人工对账（严防误重放）；
  3. `delivery.ts:132` `advance` 在 `accepted` 阶段即调用 `ready()`，要求凭据/条款/交接自 `accepted` 起齐备（严于分阶段最低语义）。
- **未验收边界**：纯后端无 UI/浏览器端到端验收；仅验证本地 bare Git 仓与 `gh --version` 只读探测，未写远端 GitHub，未接入真实客户部署、真实业务观测、真实双轨采音/ASR 或付费模型调用。

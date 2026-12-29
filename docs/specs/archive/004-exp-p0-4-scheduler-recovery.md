---
id: 004-exp-p0-4-scheduler-recovery
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix experiments/p0-4-scheduler-recovery test"
---
# 施工单：P0-4 调度核心三路线对比与休眠/重启/`unknown` 恢复实验

## 1. 目标与立项快照
- **基线提交**：`main @ 1b9dc9c`（已合入 `002` / `003` 实验基线）
- **关联产品规格**：[ADR-005](../../decisions/005-v1-core-tech-architecture.md) · [B-C-multi-bot-orchestration.md](../../product/specs/B-C-multi-bot-orchestration.md) · [data-and-api.md](../../data-and-api.md)
- **要解决的问题**：按 `ADR-005 §2.3` 在隔离目录 `experiments/p0-4-scheduler-recovery/` 用**同一组双 Agent 协作与故障场景**横向对比三条调度路线（**A：`OpenMausBot Runtime` 租约/恢复模式参考、B：`LangGraph.js` `interrupt/Command({resume})` + SQLite Checkpointer 模式参考、C：自研最小 Node 22 `node:sqlite` WAL 状态机**），实测合盖休眠时钟跳变、断网 + HTTP `ETag`/`304` 增量补拉、`SIGKILL` 强杀重启与人工接管防迟到覆盖，产出量化选型建议 `REPORT.md`。

## 2. 防造轮子调研闸门
- **能否直接通过现成 MCP / Skill / Tool 联动解决？** 不可；MCP 解决工具调用，不解决宿主休眠/重启/租约失效/迟到写隔离。
- **能否直接嵌入成熟开源组件或沿用成熟设计解决？**
  - 已调研 **路线 A**（Apache 2.0 `OpenMausBot Runtime` 租约与单步预算停机思路）、**路线 B**（`LangGraph.js` `@langchain/langgraph-checkpoint-sqlite` 的 `interrupt()` + `Command({ resume })` 持久化图机制）与 **路线 C**（Node 22 原生 `node:sqlite` WAL 事务状态机）。
  - 为避免引入重型服务端（Redis / Temporal / Kafka），实验先用轻量离线对照实现在同一套测试用例上量化三条路线的代码体积（LOC）、依赖重量、恢复确定性与维护复杂度（若无联网安装条件，明确标注 B 路线为契约等价参考实现而非第三方包实跑）。
- **若必须自建，为何只能自建？** 需实测哪条路线最契合 Daily 单人本机 `daily-host` 的 `ToolAttempt` `unknown` 对账、人工接管租约围栏与 0 外部进程依赖约束。

## 3. OpenDesign 视觉契约
- 纯后端调度与故障恢复实验，不涉及前端 UI。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `experiments/p0-4-scheduler-recovery/` 目录内的三路线实验代码、测试脚本、`.gitignore` 与 `REPORT.md`。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、其他 `experiments/*`、根目录 `package.json`；**严禁** `git commit` / `git push`。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[后端]` 禁止空 `catch {}` 吞错**：检查点、租约、状态迁移或补拉游标落盘失败必须抛出并阻断成功回执，严禁静默丢失状态。
- [x] **`[后端]` 未知副作用严禁自动重放**：外部写入超时/断连或崩溃时已发出未回执的 `ToolAttempt` 必须结算为 `unknown` 交人工对账，重启/补拉不得自动重放。
- [x] **`[后端]` 人工接管与停止必须使旧租约失效**：用户暂停/停止/接管后，旧 Worker 迟到返回的写入必须被租约版本号（`fencingToken`）硬拦截并仅留审计记录，严禁覆盖接替者或人工修改。

## 6. 验收清单与分级证据
1. **三路线同负载量化对照表**：在同一双 Agent 协作+挂起+中断+恢复场景下对比路线 A/B/C 的恢复准确率、LOC、依赖数、吞吐耗时与心智成本（诚实区分实装包 vs 等价模式实现）。
2. **合盖休眠与时钟跳变模拟**：注入虚拟时钟前进（如 `+45 min` 模拟合盖休眠），验证租约过期判定、任务暂停不暴走、不误杀已完成成果、不重复派发外部写入。
3. **断网 + HTTP `ETag` / `If-None-Match` (`304`) 增量补拉**：启动真实本机 `http.createServer` 回环服务，验证未变更返回 `304` 零冗余传输、断网期间积压变更重连后按游标完整补齐且幂等去重。
4. **真实 `SIGKILL` 崩溃恢复**：派发子进程在任务中间 `SIGKILL`，重启后从 SQLite 恢复已完成步、挂起中断点与在途 `unknown` 意图，零丢稿、零重复副作用。
5. **人工接管 Fencing Token 防覆盖**：接管触发新租约号后，旧 Worker 携带旧租约迟到提交被硬拒绝并留痕，人工稿完整保留。
6. **写盘失败阻断与 `REPORT.md` 选型结论**：模拟 SQLite 触发器写失败阻断状态推进，输出清晰推荐路线（为里程碑 4 拍板）。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过（`ctx_f6a94c4dab54`）且确认零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/004-exp-p0-4-scheduler-recovery @ fae4baa`（13 个新增文件，零外部依赖），已合入 `main`。
- **实验报告**：[REPORT.md](../../../experiments/p0-4-scheduler-recovery/REPORT.md)（推荐路线 A：租约 + 单步预算 + 本机 SQLite WAL）。
- **宿主机硬门禁（均 `exit 0`）**：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `npm --prefix experiments/p0-4-scheduler-recovery test` → `A/B/C` 各 `8/8`、`A budget halt passed`、`sharedLOC=227 externalDeps=0`
  - 宿主机 `n=30` 实测：`A` `routeLOC=25 p50/p95=1.78/4.15ms 486.4 runs/s` | `B` `routeLOC=46 p50/p95=2.04/3.96ms 424.3 runs/s` | `C` `routeLOC=20 p50/p95=1.72/9.51ms 404.1 runs/s`。
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_f6a94c4dab54`（`msg_f3b1c64abacf`），零写入核验 `13/13`，5 维裁决：`工程实现=PASS WITH NOTES / 功能完整性=PASS / 与PRD一致性=PASS / 产品设计合理性=PASS / 用户体验=PASS / 总裁决=PASS WITH NOTES`。
- **非阻断备注登记（责任人：里程碑 4 调度底座施工单）**：
  1. 预算停机仅在路线 A 实现（`A.mjs:14-15`），B/C 为无预算基线；
  2. `http.mjs:25` `bytes:0` 为常量（由 `!result.data` 守护）；
  3. 吞吐与分位数为单次本机采样；
  4. `reconcile` 后人工对账完成路径、物理合盖休眠、真实切网与多宿主竞争留待里程碑 4 补齐。

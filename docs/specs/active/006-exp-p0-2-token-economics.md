---
id: 006-exp-p0-2-token-economics
type: ai-logic
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix experiments/p0-2-token-economics test"
---
# 施工单：P0-2 多 Bot Token 经济性对照与预算非死锁实验

## 1. 目标与立项快照
- **基线提交**：`main @ ce17b36`
- **关联产品规格**：[B-C-multi-bot-orchestration.md](../../product/specs/B-C-multi-bot-orchestration.md) · [E4-trace-and-evidence.md](../../product/specs/E4-trace-and-evidence.md) · [ADR-005](../../decisions/005-v1-core-tech-architecture.md)
- **要解决的问题**：在隔离目录 `experiments/p0-2-token-economics/` 对 `BX-0681` 同题量化对比 **4 种执行模式**（单 Bot / 执行+独立复核 / 多 Bot 并行汇总 / `0 Token` 事件监听 Watcher），核算「每份合格成果平均成本（含失败、重试与返工）」、「共享企业事实 vs 重复喂全量上下文」节省率、四口径账单与预算耗尽保留已交稿非死锁续办，产出 `REPORT.md`。

## 2. 防造轮子调研闸门
- 直接复用 Node 22 内置 `node:sqlite`（WAL）实现成本账本与 `E4` `TraceSpan` 投影，零新增外部依赖。
- 依据 `ADR-005 §2.5`，把“主动减少 Bot 数量”的 4 种模式与“共享事实 + 按需读原件”机制写成可复跑确定性对照基准（诚实区分合成 Token/价格模型与真实线上计费）。

## 3. OpenDesign 视觉契约
- 纯成本核算与多 Bot 调度对照实验，不涉及前端 UI。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `experiments/p0-2-token-economics/`。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、其他 `experiments/*`、根 `package.json`；**严禁** `git commit` / `git push`。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [ ] **`[AI]` 四口径真实记账不伪造**：严格区分 `subscription / api_actual / estimated / local`，未报金额一律记 `unknown`（严禁填 `0` 冒充免费）。
- [ ] **`[AI]` 严禁正则硬解语义与复核结论**：返工触发与复核通过采用结构化枚举判断。
- [ ] **`[后端]` 禁止空 `catch {}` 吞错**：账本写失败必须阻断成功回执，预算耗尽只暂停当前任务（保留已交稿支持追加授权续办），严禁锁死整张看板。

## 6. 验收清单与分级证据
1. 4 种执行模式同题量化对照表（`每份合格成果平均成本`、失败/重试/返工损耗、人工介入次数、耗时）。
2. 共享事实 + 按需读原件 vs 重复全量上下文的 Token 节省率对比。
3. 预算耗尽（如 `25+25+15=65 > 60`）开工前合算拦截 + 运行中耗尽保留已交稿并经 `budgetDelta` 追加授权无缝汇总（不重跑前置、不锁死其他任务）。
4. `0 Token` Watcher 等待期模型调用次数严格为 `0`。
5. 四口径计费分离与 `unknown` 保真 + SQLite 写失败阻断 + `REPORT.md`。
- [ ] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [ ] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
（待主控在宿主机门禁完成后回填）

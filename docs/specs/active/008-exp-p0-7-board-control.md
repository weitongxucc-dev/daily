---
id: 008-exp-p0-7-board-control
type: backend
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix experiments/p0-7-board-control test"
---
# 施工单：P0-7 单人统一 4 列看板控盘与三项目并发压力实验

## 1. 目标与立项快照
- **基线提交**：`main @ ce17b36`
- **关联产品规格**：[B3-dispatch-and-acceptance.md](../../product/specs/B3-dispatch-and-acceptance.md) · [D1-D5-K3-inbox-approval-reconciliation.md](../../product/specs/D1-D5-K3-inbox-approval-reconciliation.md) · [H-I-issues-acceptance-delivery.md](../../product/specs/H-I-issues-acceptance-delivery.md) · [ADR-005](../../decisions/005-v1-core-tech-architecture.md)
- **要解决的问题**：在隔离目录 `experiments/p0-7-board-control/` 按 `roadmap.md` v1.0 终极出厂演练场景，基于单一 SQLite `WorkItem` 权威源模拟 **1 位 FDE 同时管理 3 个客户项目 + 多 Bot 并行 + 1 次需求变更 + 1 次执行失败 + 1 次客户退回 + 1 次审查失败 + 1 次休眠恢复**，实证全部入口（会议转办/对话/看板/Fdeer 首页待拍板）零分裂同源投影、且 30 秒内可精准定位全部需人拍板事项，产出 `REPORT.md`。

## 2. 防造轮子调研闸门
- 直接复用 Node 22 内置 `node:sqlite`（WAL）单一权威存储，参考 `002`/`004`/`005` 已验证的租约、`fencingToken`、`unknown` 防重放与 `projectId` 围栏契约，零新增 npm 依赖。

## 3. OpenDesign 视觉契约
- 纯后端状态投影与控盘压力实验，不涉及前端 UI。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `experiments/p0-7-board-control/`。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、其他 `experiments/*`、根 `package.json`；**严禁** `git commit` / `git push`。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [ ] **`[后端]` 单一 `WorkItem` 权威源零分裂**：会议转办、对话交办、4 列看板、Bot 队列与 Fdeer 首页 `等你拍板` 必须同源投影，严禁出现 `tasks` vs `cards` 分裂或状态不同步。
- [ ] **`[UI/状态]` 拆清三层角色与接单检查**：指派「我自己做」绝不拉起 Bot 或代码目录；确认分工 ≠ 已开工，须经接单/权限/依赖三点校验。
- [ ] **`[后端]` 不吞错、不串客户、不重放**：跨 3 个客户项目零串读、无空 `catch {}`、休眠恢复后 `unknown` 外部写入不自动重放、草稿零丢失。

## 6. 验收清单与分级证据
1. 单一 SQLite `WorkItem` 权威表同步投影 4 列看板（`待安排 / 进行中 / 待你确认 / 已完成`）+ Fdeer 首页待拍板（`0` 模型调用聚合）。
2. 三项目并发 + 5 类并发故障（需求变更、执行失败、客户退回、审查失败、休眠恢复）端到端压力演练。
3. **30 秒定位指标核验**：模拟 30+ 混合状态工作项下，首页仅精准浮出需人决断的 1–5 类高优事项（无噪音刷屏），并记录程序检索耗时与信息降噪比。
4. 指派真人自做不拉起 Bot/目录；停用紫烟或仅留 Fdeer 时任务保留「待安排 / 待独立审查」不自动启用她。
5. 跨客户零泄漏、休眠恢复零丢稿与 `unknown` 零重放 + `REPORT.md`。
- [ ] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [ ] Tab 2（Claude）跨家族只读质检通过且零写入

## 7. 验证命令与实测结果
（待主控在宿主机门禁完成后回填）

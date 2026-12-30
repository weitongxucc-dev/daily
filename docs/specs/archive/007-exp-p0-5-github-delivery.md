---
id: 007-exp-p0-5-github-delivery
type: infra-tool
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm --prefix experiments/p0-5-github-delivery test"
---
# 施工单：P0-5 真实 GitHub 研发交付门禁与 `#42/#44` 退回复验实验

## 1. 目标与立项快照
- **基线提交**：`main @ ce17b36`
- **关联产品规格**：[M-O-engineering-delivery.md](../../product/specs/M-O-engineering-delivery.md) · [H-I-issues-acceptance-delivery.md](../../product/specs/H-I-issues-acceptance-delivery.md) · [ADR-005](../../decisions/005-v1-core-tech-architecture.md)
- **要解决的问题**：在隔离目录 `experiments/p0-5-github-delivery/` 使用**真实本地 bare Git 仓 + 隔离 Git worktree** 跑通研发交付 6 层完成节点硬门禁、上游 `#42` 重开自动阻断下游 `#44`、客户退回缺陷挂回原责任项 `#42` 由原开发修复而 `#44` 专做独立复验防撞车，并对本机 `gh` 做只读能力探测（不写入远端 GitHub），产出 `REPORT.md`。

## 2. 防造轮子调研闸门
- 直接复用本机 `git` worktree 与 `gh` CLI（只读探测），Node 22 `node:sqlite` 记录 6 个完成节点状态、上游成果版本绑定与交付凭据，零新增 npm 依赖。

## 3. OpenDesign 视觉契约
- 纯工程交付管线与门禁实验，不涉及前端 UI。

## 4. 授权改动范围与绝对禁区
- **允许新建与修改**：仅限 `experiments/p0-5-github-delivery/`。
- **绝对禁区**：`AGENTS.md`、`DESIGN.md`、`docs/`、`packages/`、`scripts/`、`prototype/`、其他 `experiments/*`、根 `package.json`；**严禁** `git commit` / `git push` 或对真实远端 GitHub 仓库做任何写操作。

## 5. 本单专属红线（动态挂载自 [lessons-inbox.md](../../lessons-inbox.md)）
- [x] **`[工具]` 严禁跳过前层硬门禁**：6 个完成节点（`产出完成 → 任务验收 → 制品核验 → 正式生效 → 客户签收 → 业务改善`）与合并/回归前置未满足时硬阻断后层。
- [x] **`[后端]` 非软件与软件交付分别核验凭据**：制度/受控配置不强制要求 PR 合并；混合交付逐件核验，签收不可重复，客户本人确认与 FDE 代录严格区分。
- [x] **`[后端]` 禁止空 `catch {}` 与 `unknown` 自动重放**：Git 推/合超时结算 `unknown` 待人工核对；禁止重复创建两套分裂工作项。

## 6. 验收清单与分级证据
1. 真实本地 bare Git 仓 + 双隔离 worktree（`#42` 开发、`#44` 独立复验）完成分支改动、测试门禁、合入与提交哈希回执。
2. 6 层完成节点硬阻断：缺测试/未合并/带 `AC` 退回或 `needs_review` 时严禁推进发布与签收。
3. 上游 `#42` 重开（新版本 `v2`）→ 下游 `#44` 自动标 `stale / needs_review` 并阻断签收。
4. 客户退回缺陷防撞车：同一缺陷挂回原 `#42` 修复，`#44` 仅独立复验（严禁两个 Bot 并行改同一分支）。
5. 非软件交付（制度/离线制品/受控配置）与混合交付逐件生效凭据核验 + 业务改善与签收分离。
6. `gh` 只读能力探测 + `REPORT.md`。
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`
- [x] Tab 2（Claude）跨家族只读质检通过（`ctx_b6a2264e2060`）且零写入

## 7. 验证命令与实测结果
- **分支与合并**：`weitongxucc-dev/007-exp-p0-5-github-delivery @ 709fdc1`（9 个新增文件，零外部依赖），已合入 `main @ b779796`。
- **实验报告**：[REPORT.md](../../../experiments/p0-5-github-delivery/REPORT.md)
- **宿主机硬门禁（均 `exit 0`）**：
  - `node scripts/check-governance.mjs` → `Governance check PASSED`
  - `npm --prefix experiments/p0-5-github-delivery test` → **`11 pass / 0 fail / 0 skipped`**（耗时 `8440.50ms`）
  - `npm --prefix experiments/p0-5-github-delivery run probe` → `gh version 2.93.0`（`issue view / pr view / pr checks / run view --help` 全部只读 `exit 0`）
- **Tab 2（Claude）跨家族只读质检**：`dispatchId=ctx_b6a2264e2060`（`msg_c37891549c25`），零写入核验 `9/9`，5 维裁决：`工程实现=PASS WITH NOTES / 功能完整性=PASS WITH NOTES / 与PRD一致性=PASS WITH NOTES / 产品设计合理性=PASS WITH NOTES / 用户体验=PASS WITH NOTES / 总裁决=PASS WITH NOTES`。
- **非阻断备注登记（责任人：里程碑 4 交付门禁施工单）**：
  1. `probe.mjs:5-6` 与 `delivery.test.mjs:19` 正式版临时目录改放 `os.tmpdir()`；
  2. `delivery.mjs:149-153` 调为先持久化 `unknown` 再推进本地 `git.integrate`；
  3. 补齐退回先红后绿硬闸门、业务效果第 6 态「证据不足」、独立「环境阻塞」记录路径及用户侧人话报错映射。
- **未验收边界**：仅验证本地 bare Git 仓、故障注入与 `gh` 只读帮助，未验真实 GitHub 远端、双 Bot 会话、客户身份、生产部署或业务改善。

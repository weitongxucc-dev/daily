# Daily 当前排期（单线板）

- **更新日期**：2026-12-27
- **原则**：同一时间只推进 **1 个明确里程碑**；未确认轨迹级规格前不开写业务代码。

## 当前所处位置

- [x] **里程碑 0 · PRD 与文档治理定案**（已本地提交 `281950f`，保护标签 `archive/pre-v1-reset-2026-12-27`）
- [x] **里程碑 1 · 第 1 批轨迹级规格定稿**：
  - [F1–F4 快捷会议、双轨原音 ASR 与行动转办](specs/F1-F4-quick-meeting-and-asr.md)
  - [G3 / G5 渐进式客户组织架构与企业流程图谱 MCP](specs/G3-G5-org-and-process-graph.md)
  - [B / C 多 Bot 编队、语义分工、并行干预与团队合稿](specs/B-C-multi-bot-orchestration.md)
  - [D1–D5 / K3 统一收件箱、审批闸门、提案与 `unknown` 对账](specs/D1-D5-K3-inbox-approval-reconciliation.md)
- [ ] **里程碑 1.5 · V6 低保真可交互 UI 走查（三轮渐进，基于 V5 升级）+ 全部 65 项规格 + 产品关键决策收口**（Q1–Q5 已拍板并写入 [decisions-and-benchmarks.md](decisions-and-benchmarks.md)、[prd.md](prd.md) 与对应规格书；待确定先将 Q1–Q5 同步进 V6 原型走查终审，还是直接进入 `ADR-003`（代码增删改路线））：
  - [x] 第 1 轮：修复 8 项 V5 P0 缺陷 + 第一次实战交付闭环 + Bot 模板库 / 三 Tab 扩展中心 / 记忆与技能规范（`339950a`）
  - [x] 第 2 轮：精简左侧栏 + 零工程术语界面 + 专注工作区布局 + 唯一 4 列助手驱动看板与研发交付闭环（`6b261c2`）
  - [x] 第 3 轮：跨客户资料隔离与脱敏共享、轻量笔记本、候选资产脱敏审阅、团队同步冲突与保存失败保护 + 补齐全部第 2 批规格（`H/I`、`E/G/J/L`）

## 接下来 3 步（按顺序串行）

1. **里程碑 2 · 代码增删改路线拍板（`ADR-003`（代码增删改路线））**
   - 待 V6 低保真 UI 三轮走查通过后，对照已定案的 `docs/product/prd.md`、`docs/data-and-api.md`、`docs/product/specs/` 与原型，逐模块裁定现有 `apps/workbench`、`apps/desktop`、`packages/*`、`upstream/plane`、`android/` 的「保留 / 改造 / 冻结 / 删除」，敲定原地瘦身还是干净重建新核心壳。
2. **里程碑 3 · 清洗 GitHub 现有 32 张开放 Issue**
   - 按新 PRD 与 `ADR-003`（代码增删改路线） 范围，保留核心并重写验收条件，把非 v1 票明确标记原因后延期关闭。
3. **里程碑 4 · 实施并跑通第一次与第二次连续实战交付**
   - 拿同一脱敏客户案例（`BX-0681` 退单 → `H-07 / S-01` → `RC1` 退回 → `RC2` 修复 → 发布与回滚）验证端到端闭环。

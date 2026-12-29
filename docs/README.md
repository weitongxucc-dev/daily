# 文档总索引

> 本文件仅作导航地图，严控 80 行以内，不堆砌长正文。
> **禁读声明**：`docs/archive/` 仅保存历史快照（保护标签 `archive/pre-v1-reset-2026-12-27`），严禁作为现行规划、编码或审查依据。

## 产品与设计真值
- 产品总纲（PRD v1.0）：[docs/product/prd.md](product/prd.md)
- 产品决策、标杆借鉴与 Q1–Q5：[docs/product/decisions-and-benchmarks.md](product/decisions-and-benchmarks.md)
- 轨迹级功能拆解与验收方法：[docs/product/methodology.md](product/methodology.md)
- 当前单线排期板：[docs/product/roadmap.md](product/roadmap.md)
- 67 项功能轨迹级规格分册：[docs/product/specs/README.md](product/specs/README.md)
- 全局视觉规范与反模式禁令：[DESIGN.md](../DESIGN.md)（令牌基线：[docs/design/tokens-baseline.md](design/tokens-baseline.md)）
- 单页原型与交互状态模板：[docs/design/_template-feature-design.md](design/_template-feature-design.md)
- Open Design 设计源与当前版本验收矩阵：[docs/design/workbench-v1-prototype.md](design/workbench-v1-prototype.md)

## 技术与架构真值（代码外不可见的约束）
- 系统架构与目录边界地图：[docs/architecture.md](architecture.md)
- 数据模型、唯一权威与接口契约：[docs/data-and-api.md](data-and-api.md)
- 本地开发、测试与环境排障手册：[docs/runbook.md](runbook.md)
- 架构决策记录（决策墓碑）：
  - 模板：[000-template-adr.md](decisions/000-template-adr.md)
  - [ADR-001 本机 Harness 控制面与生态复用](decisions/001-harness-first-and-ecosystem-reuse.md)
  - [ADR-002 FDE 四拍架构（事实→立项→构建→演进）与低认知负载交互](decisions/002-fde-four-stage-and-low-load-ux.md)
  - [ADR-003 FDE 六大基础载体与不重造飞书架构](decisions/003-fde-workspace-artifacts-and-no-feishu-rebuild.md)
  - [ADR-004 退役旧代码基线并重建干净核心](decisions/004-retire-legacy-code-and-rebuild-core.md)
  - [ADR-005 Daily v1.0 核心技术架构、最小切面与前置实验](decisions/005-v1-core-tech-architecture.md)

## 施工单生命周期（进入编码后启用）
- 施工单标准模板：[docs/specs/_template.md](specs/_template.md)
- 进行中：暂无（下一张待 Open Design 视觉定稿后立项，`docs/specs/active/`）
- 已归档（含宿主机硬门禁与跨家族 QA 留证）：[001-retire-legacy-code.md](specs/archive/001-retire-legacy-code.md)（`docs/specs/archive/`）

## 多 Agent 协作与角色手册
- 主控编排与并行纪律：[orchestrator.md](../.agents/roles/orchestrator.md)
- 施工者执行纪律：[executor.md](../.agents/roles/executor.md)
- 只读质检与红线审计：[qa.md](../.agents/roles/qa.md)

## 经验与红线孵化
- 实战排雷与红线孵化池：[docs/lessons-inbox.md](lessons-inbox.md)

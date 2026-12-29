# Daily

Daily 是面向 AI 原生 FDE / 企业交付团队的**入企实施交付工作台**（兼容软件研发与流程、制度、配置等非软件交付）；**v1.0 收紧为单人 FDE 本地优先**。定位、边界与当前排期见 [PRD v1.0](docs/product/prd.md) 与 [roadmap.md](docs/product/roadmap.md)。

## 当前阶段

仓库已按 [ADR-004](docs/decisions/004-retire-legacy-code-and-rebuild-core.md) 启动旧代码基线退役（完整历史代码封存于 Git 保护标签 `archive/pre-code-cleanup-2026-12-27`），并同步推进 Open Design 高保真视觉定稿；定稿后将以干净的 **`Electron + React + TypeScript + SQLite`** 重建新核心。

- **低保真可交互原型**：直接用 Chrome / Edge 打开 [prototype/daily-v6.html](prototype/daily-v6.html)（走查指引：[prototype/README.md](prototype/README.md)）。
- **本地验证命令（Node.js 22.15+）**：
  - 治理硬门禁：`node scripts/check-governance.mjs`
  - 契约与运行时测试：`npm test`（暂留 `packages/contracts`、`packages/runtime`、`packages/connectors`）

## 当前文档

- [协作宪法](AGENTS.md)
- [文档总索引](docs/README.md)
- [Daily 产品总纲（PRD v1.0）](docs/product/prd.md)
- [产品决策、标杆借鉴与 2027-06 护城河](docs/product/decisions-and-benchmarks.md)
- [全局视觉与交互宪法](DESIGN.md) · [视觉令牌基线](docs/design/tokens-baseline.md)
- [系统架构与生态边界](docs/architecture.md) · [ADR-001](docs/decisions/001-harness-first-and-ecosystem-reuse.md) · [ADR-002](docs/decisions/002-fde-four-stage-and-low-load-ux.md) · [ADR-003](docs/decisions/003-fde-workspace-artifacts-and-no-feishu-rebuild.md) · [ADR-004](docs/decisions/004-retire-legacy-code-and-rebuild-core.md) · [ADR-005](docs/decisions/005-v1-core-tech-architecture.md)
- [数据模型与接口契约](docs/data-and-api.md)
- [本地开发与环境手册](docs/runbook.md)
- [当前单线排期板](docs/product/roadmap.md)

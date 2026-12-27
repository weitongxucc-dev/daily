# ADR-004：退役旧代码基线并重建干净核心架构

- **状态**：已采纳
- **日期**：2026-12-27
- **关联施工单**：[001-retire-legacy-code.md](../specs/archive/001-retire-legacy-code.md)
- **永久保护标签**：`archive/pre-code-cleanup-2026-12-27`（对应退役前 `main @ e0c3634`）

## 1. 背景与痛点
对仓库实测盘点发现，历史代码包袱已严重阻碍新产品落地：
- `upstream/plane/` 占 **5,241 文件 / 586,183 行（55.6 MB）**，但早已在 `ADR-001` 决定永久隔离禁用；
- `packages/plane-adapter/`、`packages/plane-reuse/` 与 `apps/desktop/`（9,411 行早期研究原型）已偏离现行定位；
- `apps/workbench/`（393 文件 / 75,736 行）为无 TypeScript 覆盖的原生 JS + 单文件全量拷贝 `workspace.json`，内部混杂大量 Cut List 废模块（自研供应商 + DPAPI 凭据库、投票、离线激活码、内置浏览器、23 空壳市场、`android/`）及违规旧实现（正则意图、偷扫 30 天历史、群协作清零能力），且与 `ADR-003` 选定的 React 开源生态（BlockNote / TipTap、TanStack Table、React Flow、Excalidraw）天然冲突。

## 2. 最终决策
1. **先打永久保护标签封存**：`archive/pre-code-cleanup-2026-12-27` 零损失保留全部历史源码（未来需要参考 `engines.mjs`、`codex-session.mjs`、`kimi.mjs`、`worktrees.mjs`、`local-asr.mjs` 时随时可查）。
2. **通过施工单 `001-retire-legacy-code` 退役旧代码**：删除 `upstream/plane/`、`packages/plane-adapter/`、`packages/plane-reuse/`、`apps/desktop/`、`apps/workbench/` 与未跟踪 `dist-electron/`；精简根 `package.json` 与 `tsconfig.workspace.json`。
3. **暂留零依赖共享骨架**：保留 `packages/contracts/`、`packages/runtime/`、`packages/connectors/`（8,606 行，Node 22 原生通过 32/32 单测），待新核心立项时评估复用或替换。
4. **选定新核心路线**：待 **Open Design** 高保真视觉定稿后，按三权分立施工单以 **`Electron + React + TypeScript + SQLite`** 从零搭建干净新核心。
5. **令牌基线无损迁移**：原 `apps/workbench/DESIGN.md` 已迁至 [tokens-baseline.md](../design/tokens-baseline.md)。

## 3. 明确否决的方案（决策墓碑：防后来 AI 复辟）
- **原地手术瘦身 `apps/workbench/`**：在 3 万行无 TS 原生 JS（`app.js` 5,440 行）与单文件 `workspace.json` 上硬塞 React 开源组件和改 188 个耦合旧测试，返工与回归成本远高于干净重建。
- **继续保留 `upstream/plane/` 或 `packages/plane-*` 在默认分支中**：持续制造 58 万行索引噪音与误用风险。

## 4. 代价与推翻条件
- **代价**：在 Open Design 定稿并启动新核心前，仓库内暂时不再提供可启动的旧桌面应用（仅保留可交互原型 [prototype/daily-v6.html](../../prototype/daily-v6.html) 与 `packages/contracts|runtime|connectors` 契约/运行时测试）。
- **推翻条件**：仅当需要临时回看某段历史实现细节时从 `archive/pre-code-cleanup-2026-12-27` 只读检出参考，禁止重新合并回 `main`。

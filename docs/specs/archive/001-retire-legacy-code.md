---
id: 001-retire-legacy-code
type: infra-tool
baseline_ref: main
verify_commands:
  - "node scripts/check-governance.mjs"
  - "npm test"
---
# 施工单：退役旧代码基线（Plane / Desktop / Workbench）

## 1. 目标与立项快照
- **基线提交**：`main`（含保护标签 `archive/pre-code-cleanup-2026-12-27`）
- **关联决策**：[ADR-004](../../decisions/004-retire-legacy-code-and-rebuild-core.md)
- **要解决的问题**：按 `ADR-004` 彻底清除已退役的 `upstream/plane/`、`packages/plane-adapter/`、`packages/plane-reuse/`、`apps/desktop/`、`apps/workbench/` 与旧构建产物残留，收紧根 `package.json` 与 `tsconfig.workspace.json`，为后续 `Electron + React + TypeScript + SQLite` 新核心留出绝对干净的仓库基线。

## 2. 防造轮子调研闸门
- **能否直接通过现成 MCP / Skill / Tool 联动解决？**：本单为仓库既有退役目录清理，使用标准 Git/文件系统与 Node 22 原生测试。
- **能否直接嵌入成熟开源组件或沿用成熟设计解决？**：不涉及新增组件。
- **若必须自建，为何只能自建？**：无新增自建能力；历史源码已封存于永久标签 `archive/pre-code-cleanup-2026-12-27`。

## 3. OpenDesign 视觉契约
- 本单不涉及任何前端/UI 改动（原令牌基线已迁至 `docs/design/tokens-baseline.md`）。

## 4. 授权改动范围与绝对禁区
- **允许删除**：
  - `upstream/plane/`（若删除后 `upstream/` 为空可一并移除空目录）
  - `packages/plane-adapter/`
  - `packages/plane-reuse/`
  - `apps/desktop/`
  - `apps/workbench/`（若删除后 `apps/` 为空可一并移除空目录）
  - `dist-electron/`（若当前工作区存在该未跟踪目录则移除）
- **主控增补授权删除（因直接导入已退役的 `apps/desktop/src/main/services/daily-runtime.ts` 且写入 Electron stub）**：
  - `packages/runtime/src/github-delivery.test.ts`
  - `packages/runtime/src/issue-lifecycle-traceability.test.ts`
  - `packages/runtime/src/p0.3-acceptance.test.ts`
  - `packages/runtime/src/workspace-selection.test.ts`
  - 上次运行失败测试时重新生成的空 `apps/` 目录（若存在）
- **允许修改**：
  - `packages/runtime/src/index.test.ts`：仅删除末尾 3 行注释与 `await import('./p0.3-acceptance.test.ts');`，保留全部 `InMemoryRunStore` 断言。
  - `package.json`：将 `"workspaces"` 收紧为 `["packages/*"]`；更新 `"scripts"` 为：
    - `"check:governance": "node scripts/check-governance.mjs"`
    - `"test:contracts": "node --experimental-strip-types packages/contracts/src/index.test.ts"`
    - `"test:runtime": "node --experimental-strip-types --test --test-concurrency=1 packages/connectors/src/*.test.ts packages/runtime/src/*.test.ts"`
    - `"test": "npm run check:governance && npm run test:contracts && npm run test:runtime"`
  - `tsconfig.workspace.json`：移除 `apps/desktop/...` 相关的 `include`、`exclude`、`typeRoots` 项，`"types"` 仅保留 `["node"]`（保留 `packages/**/*.ts` 与其余严格编译选项）。
- **绝对禁区**：
  - `AGENTS.md`、`DESIGN.md`、`README.md`、`docs/`、`.agents/`、`scripts/`、`prototype/`
  - `packages/contracts/`、`packages/runtime/`、`packages/connectors/`
  - `artifacts/`
  - **严禁**执行 `git commit`、`git push`、`git tag` 或 `gh pr create`。

## 5. 本单专属红线（动态挂载自 `docs/lessons-inbox.md`）
- [x] **严守白名单**：绝不误删保留的 `packages/contracts/`、`packages/runtime/`、`packages/connectors/` 与 `prototype/`，绝不触碰禁区文档。
- [x] **诚实汇报实测结果**：在报告中完整列出删除的目录、修改后的 `package.json` 与 `tsconfig.workspace.json`，如实汇报 `node scripts/check-governance.mjs` 与 `npm test` 输出；沙箱受限时标注待宿主机复验，严禁伪造通过或关闭校验。
- [x] **根级测试统一口径**：确保 `npm test` 完整串联 `check:governance`、`test:contracts` 与 `test:runtime`，不再保留失效的 `test:plane` 或工作台脚本引用。

## 6. 验收清单与分级证据
- [x] 宿主机硬门禁（`verify_commands`）全部 `exit 0`（由主控在宿主机实跑）
- [x] 跨家族只读质检（Tab 2 Claude）裁决 `PASS WITH NOTES`（`ctx_1e68d7dc9c4d`）且 `git status --short` 确认质检零写入
- [x] 确认 `packages/contracts/`、`packages/runtime/`、`packages/connectors/`、`prototype/`、`docs/` 完好无损

## 7. 验证命令与实测结果
（主控宿主机实跑，工作区：`/Volumes/Dujiangyan-VM/Orca/Daily/001-retire-legacy-code`）
- `node scripts/check-governance.mjs` → `exit 0`（`Governance check PASSED`）
- `npm test`（串联 `check:governance` + `test:contracts` + `test:runtime`）→ `exit 0`；运行时与连接器测试 **`28 pass / 0 fail / 0 skipped`**（耗时 `1748.06 ms`）
- `git diff --check` → `exit 0`（无告警）
- 目录清理检查：`test ! -e apps && test ! -e upstream` → `CLEAN_DIRS_OK`
- `git status --short` 汇总：`428 D apps/`、`5241 D upstream/`、`15 D packages/`、`1 M packages/runtime/src/index.test.ts`、`1 M package.json`、`1 M tsconfig.workspace.json`、`1 M docs/specs/active/001-retire-legacy-code.md`（主控增补与门禁回填）。
- **Tab 2 Claude 只读质检**：裁决 `PASS WITH NOTES`（dispatch `ctx_1e68d7dc9c4d`），主控逐字节核对确认质检过程零文件写入。

# 本地开发与环境手册 (runbook.md)

## 1. 环境前置
- **运行时版本**：Node.js `>= 22.15`
- **本机执行引擎**：用户自带并已登录的 CLI / ACP Harness（Claude Code、Codex、Kimi Code、OpenCode 等）
- **常见环境变量清单**（只写变量名与用途，严禁写入任何真实密钥或 Token）：
  - `DAILY_WORKBENCH_PORT`：覆盖本机工作台宿主默认端口（默认 `43821`）
  - `DAILY_WORKBENCH_DATA`：覆盖本机工作台默认数据目录（默认 `~/.daily-workbench`）
  - `DAILY_WORKBENCH_KIMI_BIN`：可选指定 `kimi` 可执行文件或 JS 入口

## 2. 常用精确命令（可直接写入施工单 `verify_commands`）
- **治理硬门禁**：`node scripts/check-governance.mjs`
- **统一默认门禁（治理 + 契约 + 运行时/连接器）**：`npm test`
- **契约测试**：`npm run test:contracts`
- **运行时与连接器测试**：`npm run test:runtime`

> 历史说明：旧版 `apps/workbench/`、`apps/desktop/` 与 `upstream/plane/` 已按 [ADR-004](decisions/004-retire-legacy-code-and-rebuild-core.md) 退役并封存于 Git 保护标签 `archive/pre-code-cleanup-2026-12-27`；Open Design 视觉定稿后将启动全新 `Electron + React + TypeScript + SQLite` 核心。

## 3. 低保真原型走查（不连接真实模型或后端）
- 直接用 Chrome / Edge 打开 [prototype/daily-v6.html](../prototype/daily-v6.html)，走查路径见 [prototype/README.md](../prototype/README.md)。

## 4. 已知环境怪癖与绕过方式
- **沙箱监听权限受限（`listen EPERM`）**：Codex 等沙箱环境可能禁止绑定本地端口，导致 HTTP/IPC 类测试假失败。施工者须如实标注为环境限制，统一由主控在宿主机终端运行完整门禁并回填真实结果。
- **沙箱 `.git/index.lock` 权限限制**：部分沙箱内禁止写入 `.git/index.lock`，只读检查照常执行，涉及 `git commit` 由主控在获授权宿主终端完成。

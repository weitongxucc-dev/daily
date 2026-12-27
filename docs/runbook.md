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
- **安装工作台依赖**：`npm --prefix apps/workbench ci --workspaces=false`
- **启动正式工作台桌面端**：`npm start`
- **仅启动工作台本机宿主**：`npm run workbench:host`
- **工作台设计令牌与 UX 校验**：`node --test apps/workbench/test/ux-audit.test.mjs`
- **工作台全量测试**：`npm run test:workbench`
- **根级契约/运行时/安全测试**：`npm test`
- **根级类型检查**：`npm run typecheck`
- **构建研究原型桌面端**：`npm run build:desktop`

## 3. 低保真原型走查（不连接真实模型或后端）
- 直接用 Chrome / Edge 打开 [prototype/daily-v6.html](../prototype/daily-v6.html)，走查路径见 [prototype/README.md](../prototype/README.md)。

## 4. 已知环境怪癖与绕过方式
- **沙箱监听权限受限（`listen EPERM`）**：Codex 等沙箱环境可能禁止绑定本地端口，导致 HTTP/IPC 类测试假失败。施工者须如实标注为环境限制，统一由主控在宿主机终端运行完整门禁并回填真实结果。
- **沙箱 `.git/index.lock` 权限限制**：部分沙箱内禁止写入 `.git/index.lock`，只读检查照常执行，涉及 `git commit` 由主控在获授权宿主终端完成。
- **根级测试与工作台测试割裂**：当前 `npm test` 与 `npm run typecheck` 尚未完整覆盖 `apps/workbench/` 的 JS 代码；改动工作台时**必须**额外运行 `npm run test:workbench` 或对应测试文件，不得仅凭根级绿灯判定通过。
- **可选依赖提示**：完整群协作测试在部分工作树若缺少 `parse5` 会无法启动，需如实记录未运行边界，严禁伪造通过或擅自安装未授权依赖。

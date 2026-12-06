# Daily 桌面 Smoke 验收记录

## 环境

- 日期：2026-12-06
- 平台：macOS，Node.js v24.22.1
- 提交：`b87059e`
- Profile：`/tmp/daily-electron-profile-DnYzla`
- Workspace：`/tmp/daily-electron-workspace-tAq9uh`

## 结果

| 检查项 | 结果 | 证据与限制 |
| --- | --- | --- |
| `npm test` | 通过 | contracts、runtime、Plane 隔离测试通过 |
| `npm run typecheck` | 通过 | workspace TypeScript 检查通过 |
| `npm run build:desktop` | 通过 | 主进程编译和 Renderer 打包通过 |
| 真实 Electron 启动 | 未执行 | npm 包存在，但对应 Electron 二进制未安装。包内安装脚本下载失败，缓存中只有 x64 的 Electron 38，当前环境无法正常运行 |
| 真实 GUI 操作 | 未执行 | Orca 返回 `unsupported_capability`，当前没有 macOS 原生 Computer Use provider |
| Issue、Run、Evidence、Context、导出、重启 | 未执行 | 依赖真实 Electron 窗口，不能用 Node 测试替代 |
| IPC sender 负向验证 | 未执行 | 当前没有第二窗口 Electron Harness |

## 已完成的替代验证

Node 回归覆盖本地 Issue、Run、Evidence、Context、Deliverable、Squad 取消、重试、持久化恢复和审批恢复。`pending-runs.json` 的跨进程模拟验证通过，审批请求在重建 Runtime 后可以继续执行，并在成功后清理待处理记录。

真实 Electron 验收需要在具备匹配架构 Electron 二进制和 GUI 驱动的 macOS 环境重新执行。此次记录不把构建或 Node 测试记为桌面交互通过。

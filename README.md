# Daily

Daily 是面向个人、一人公司（OPC 创业者）和小团队的本地优先多 Bot 协作工作台，Mac 优先并兼顾 Windows。产品深度优化 FDE 从现场采集、证据溯源、方案共创、审批执行到业务验收的全流程（是否消项取决于现场效果，而非开发任务是否关闭），也支持用自由会话和自定义 Bot 处理日常工作。

## 启动正式 Daily 工作台

正式工作台位于 `apps/workbench/`。在仓库根目录用 Node.js 22.15+ 启动宿主，再打开浏览器中的工作台。

```bash
npm start
```

默认访问 [本机工作台](http://127.0.0.1:43821/)。`npm run workbench:host` 也可启动宿主。数据默认保存在 `~/.daily-workbench`，可用 `DAILY_WORKBENCH_PORT` 和 `DAILY_WORKBENCH_DATA` 指定端口与目录。运行工作台测试使用 `npm run test:workbench`。

打开 Electron 桌面窗口时，在仓库根目录执行以下命令。窗口可复用同端口的同版宿主，也会按需启动宿主。

```bash
npm --prefix apps/workbench ci --workspaces=false
npm run workbench:desktop
```

[工作台使用、便携构建与配对部署](apps/workbench/README.md)

## 启动 Daily 研究与审计原型

`apps/desktop/` 用于研究上下文、Connector 审批、审计和导出验收，包含 #5 和 #6 的 Electron 回归。窗口标题和应用内品牌均显示「Daily 研究与审计原型」。

```bash
npm --prefix apps/desktop ci --workspaces=false
npm run build:desktop
npm --prefix apps/desktop start
```

用 `npm --prefix apps/desktop run web` 可单独预览原型界面。根目录的原型与 Runtime 校验命令为 `npm test`、`npm run typecheck` 和 `npm run build:desktop`。[#5 / #6 联合验收与复跑](docs/acceptance/issue05-06-desktop-joint.md)

## 当前文档

- [产品蓝图 v1](docs/product-blueprint-v1.md)
- [产品边界与权威决策](docs/product-boundary.md)
- [工作台启动与使用](apps/workbench/README.md)
- [实现 Issue 清单](docs/issue-roadmap.md)
- [产品需求文档](consulting-problem-delivery-prd.md)
- [桌面客户端实施计划](desktop-client-implementation-plan.md)
- [Plane 源码基础与复用边界](docs/architecture/plane-base.md)

P0.3 端到端验收由 `npm test` 中的 `packages/runtime/src/p0.3-acceptance.test.ts` 执行，覆盖单 Agent、并行 Squad Run、REA CLI 失败、Evidence 汇总、Context 审核、Solution Issue 和 Markdown Deliverable 导出。验收结果分为三类。单 Agent 和 Squad 使用 `MockReaTransport`，CLI 错误使用临时可执行脚本模拟 JSON-over-stdin/stdout 协议，本地交付链路使用临时 JSON 文件和导出文件。测试没有连接真实 REA CLI 或 Plane 服务，真实 CLI 结果需要在配置了 `reaCli` 的目标桌面环境中单独记录。

本地 JSON 数据文件均带 `version: 1`。升级 schema 时先备份原文件，再执行显式版本迁移和原子替换，启动后重新打开 Store 校验关键 ID。未知版本会保持原文件并进入阻塞状态，避免当作空工作区继续运行。故障状态、错误码和恢复边界见[第一条纵向闭环架构说明](docs/architecture/vertical-slice.md)。

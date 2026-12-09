# Daily

Daily 是面向个人、一人公司（OPC 创业者）和小团队的本地优先多 Bot 协作工作台，Mac 优先并兼顾 Windows。产品深度优化 FDE 从现场采集、证据溯源、方案共创、审批执行到业务验收的全流程（是否消项取决于现场效果，而非开发任务是否关闭），也支持用自由会话和自定义 Bot 处理日常工作。

## 当前文档

- [产品蓝图 v1](docs/product-blueprint-v1.md)
- [产品边界与权威决策](docs/product-boundary.md)
- [工作台启动与使用](apps/workbench/README.md)
- [实现 Issue 清单](docs/issue-roadmap.md)
- [产品需求文档](consulting-problem-delivery-prd.md)
- [桌面客户端实施计划](desktop-client-implementation-plan.md)
- [Plane 源码基础与复用边界](docs/architecture/plane-base.md)

## 运行 Daily 工作台

`apps/workbench/` 是 Daily 统一桌面工作台（已合入 Wave 1–2：本地优先宿主、时效激活码门禁、本机 Agent/对话扫描、FDE 问题闭环、企业流程图谱内置 MCP、macOS Turn Island）。工作台宿主使用 Node.js 22.15+，默认监听 `127.0.0.1:43821`，数据保存在 `~/.daily-workbench`。可以用 `DAILY_WORKBENCH_PORT` 与 `DAILY_WORKBENCH_DATA` 指定端口和目录。

```bash
npm run workbench:host
npm run test:workbench
```

宿主可从浏览器打开。启动 Electron 窗口前先安装桌面依赖，再执行桌面入口。Electron 窗口可连接同端口上已经启动的同版宿主，也可按需启动宿主。

```bash
npm --prefix apps/workbench ci --workspaces=false
npm run workbench:desktop
```

## 运行现有 FDE 桌面入口

`apps/desktop/` 保留早期 FDE 桌面原型，使用 Daily 自有领域模型、Runtime 和连接器；统一工作台与分期进展见[产品蓝图](docs/product-blueprint-v1.md)和[实现 Issue 清单](docs/issue-roadmap.md)。Plane 与 Multica 的关系见[产品边界](docs/product-boundary.md)。

```bash
npm --prefix apps/desktop install --workspaces=false
npm --prefix apps/desktop run web
```

`npm run web` 用浏览器预览渲染层。运行 Electron 桌面窗口使用 `npm run dev`。

根目录提供以下校验命令：

```bash
npm test
npm run typecheck
npm run build:desktop
```

P0.3 端到端验收由 `npm test` 中的 `packages/runtime/src/p0.3-acceptance.test.ts` 执行，覆盖单 Agent、并行 Squad Run、REA CLI 失败、Evidence 汇总、Context 审核、Solution Issue 和 Markdown Deliverable 导出。验收结果分为三类。单 Agent 和 Squad 使用 `MockReaTransport`，CLI 错误使用临时可执行脚本模拟 JSON-over-stdin/stdout 协议，本地交付链路使用临时 JSON 文件和导出文件。测试没有连接真实 REA CLI 或 Plane 服务，真实 CLI 结果需要在配置了 `reaCli` 的目标桌面环境中单独记录。

本地 JSON 数据文件均带 `version: 1`。升级 schema 时先备份原文件，再执行显式版本迁移和原子替换，启动后重新打开 Store 校验关键 ID。未知版本会保持原文件并进入阻塞状态，避免当作空工作区继续运行。故障状态、错误码和恢复边界见[第一条纵向闭环架构说明](docs/architecture/vertical-slice.md)。

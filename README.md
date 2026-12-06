# Daily

Daily 是一个面向软件开发、咨询、研究和服务产品开发的通用问题解决与交付桌面客户端。

Problem-to-Delivery Workbench 是 Daily 的工作台定位描述。

Daily 借鉴 Plane 的 Work Item、状态流和协作交互，也借鉴 Multica 的 Issue-Agent 运行方式。Daily 保持独立产品形态，自己的本地领域模型和 Agent Runtime 不依赖 Plane 服务。

## 当前文档

- [产品边界与权威决策](docs/product-boundary.md)
- [实现 Issue 清单](docs/issue-roadmap.md)
- [产品需求文档](consulting-problem-delivery-prd.md)
- [桌面客户端实施计划](desktop-client-implementation-plan.md)
- [Plane 源码基础与复用边界](docs/architecture/plane-base.md)

## 产品方向

Daily 以本地工作区、Agent Runtime、REA、GitHub 和 MCP Connector 为核心，支持从目标、问题、证据到执行和交付的完整链路。Plane 和 Multica 只用于产品研究，Plane 适配代码保持隔离，未来是否接入需要单独评审，不进入 Daily 核心路径。

当前阶段聚焦软件开发和咨询两个垂直切片，移动端暂不规划。

## 运行桌面原型

```bash
cd apps/desktop
npm install
npm run web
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

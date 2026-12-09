# Daily

Daily 是面向内部 FDE 团队的 Agent 工作台。在同一次企业交付中，它先协助调研与问题诊断，再协助软件开发；是否消项取决于现场效果，而不是开发任务是否关闭。

## 当前文档

- [产品边界与权威决策](docs/product-boundary.md)
- [实现 Issue 清单](docs/issue-roadmap.md)
- [产品需求文档](consulting-problem-delivery-prd.md)
- [桌面客户端实施计划](desktop-client-implementation-plan.md)
- [Plane 源码基础与复用边界](docs/architecture/plane-base.md)

## 产品方向

首版目标是 Electron 客户端、Supabase 权威数据、本地与独立托管的云端 Runtime。Plane 和 Multica 提供设计参考，不是运行依赖。下列命令与测试对应仓库现有的本地原型，并非云端产品的验收证明。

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

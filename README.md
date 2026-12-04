# Daily

Daily 是一个面向软件开发、咨询、研究和服务产品开发的通用问题解决与交付桌面客户端。

Problem-to-Delivery Workbench 是 Daily 的工作台定位描述。

Daily 基于 Plane 开源代码发展，Plane 作为项目、Workspace 和 Work Item 的基础能力来源。Daily 保持独立产品形态，并在其上增加 Agent、Evidence、Context Package 和交付编排能力。

## 当前文档

- [产品需求文档](consulting-problem-delivery-prd.md)
- [桌面客户端实施计划](desktop-client-implementation-plan.md)
- [Plane 源码基础与复用边界](docs/architecture/plane-base.md)

## 产品方向

桌面客户端连接 Plane、Agent Runtime、REA、GitHub 和其他 MCP Connector，支持从目标、问题、证据到执行和交付的完整链路。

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

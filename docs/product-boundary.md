# Daily 产品边界与权威决策

## 状态

- 决策状态：已确认
- 最近更新：2026-12-12
- 适用范围：产品、架构、代码、测试、Issue 拆分和开发任务

## 产品关系

Daily、Plane 和 Multica 是三个独立产品。

- Daily 是独立的本地优先 Electron 多 Bot 协作工作台，深度优化 FDE 诊断到交付闭环。目标用户、日常交办、群组协作与可选 FDE 专业能力、商业规则和实施分期由[产品蓝图 v2](product-blueprint-v1.md)定义。
- Plane 只提供项目管理、Work Item、状态流和协作交互方面的参考。
- Multica 只提供 Issue、Agent、Run、Squad 和工作流方面的参考。
- Daily 的运行、数据存储、Agent、Connector、Evidence、Context Package 和 Deliverable 都由 Daily 自己负责。

Daily 的核心流程不要求 Plane 服务、Plane 地址、Plane 账号或 Plane API Key。没有任何 Plane 配置时，Daily 必须能够完成 Issue 创建、Agent Run、Evidence 保存、Context 审核和 Deliverable 导出。

## 核心架构边界

```text
Daily Desktop (Electron + Turn Island)
→ Daily Local Host & Domain Model（本地优先，可选云同步）
→ Local CLI Agents / Local Files / GitHub / MCP / User-defined Connectors
```

Plane 不出现在这条核心链路中。`packages/plane-adapter`、`packages/plane-reuse` 和 `upstream/plane` 属于参考或隔离的兼容层，不能被用来定义 Daily 的领域对象、核心流程或验收条件。

## Plane 代码的处理规则

- 允许阅读 Plane 源码和交互作为设计研究材料。
- 允许保留隔离的 Plane 适配代码，前提是它不成为 Daily 启动、运行、测试和发布的依赖。
- Plane 适配代码不进入默认用户路径，不改变 Daily 本地或可选云端领域数据的权威性。
- Plane 导入、同步和回写属于未来单独评审的外部集成，不属于当前 MVP 和主路线。
- 新 Issue、Run、Evidence、Context Package 和 Deliverable 不得因为 Plane 适配而改变数据结构或生命周期。

## 外部连接器规则

连接器覆盖现场资料、访谈、代码和交付工具，按 PRD 的连续验收需要接入。连接器负责读取外部资料或调用外部工具，结果统一转换为 Daily Evidence。

任何新连接器都必须说明数据来源、凭据边界、错误状态、离线行为、Evidence 映射和测试来源。引用“同步”“回写”“外部 Work Item”时，必须明确它属于可选集成方案，不能写成 Daily 的核心流程。

## 现有代码的过渡状态

Wave 1–2 已将统一桌面壳、回环宿主、FDE 问题闭环、企业流程图谱 MCP、时效激活码门禁、本机扫描与 Turn Island 落地到 [`apps/workbench/`](../apps/workbench/README.md)。早期 FDE 桌面原型仍保留在 `apps/desktop/`，领域契约、Runtime 与连接器库保留在 `packages/contracts`、`packages/runtime` 和 `packages/connectors` 并持续回归。

仓库保留 Plane adapter、Plane 类型复用和上游源码作为参考或隔离的可选兼容层。Daily 核心的 contracts、Runtime、Electron Main、Preload 和默认 Renderer 已不再包含 Plane 连接、配置、Issue 查询或评论回写入口。后续代码任务不得把这些隔离包重新接入默认工作流，核心测试也不得要求 Plane 配置。

## 决策冲突处理

文档出现冲突时，按以下顺序判断：

1. 用户最新确认的产品决策。
2. 本文件的产品边界。
3. [产品蓝图 v2](product-blueprint-v1.md)定义的产品定位、产品规则和实施分期。
4. [主 PRD](product-requirements.md)的通用行为与 [FDE 需求文档](../consulting-problem-delivery-prd.md)的场景需求和验收。
5. `docs/architecture/` 下的架构说明。
6. 调研材料、历史方案和参考产品观察。

历史文档中的 Plane 集成设计只表示曾经考虑过的可选方案。它不能覆盖本文件的独立产品决策。

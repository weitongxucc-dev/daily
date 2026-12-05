# 仓库协作指南

## 任务理解与执行

- 先从当前请求、已确认决策和直接相关文件确定目标、范围与完成条件，再开始修改。
- 用户最新明确要求优先于历史讨论、旧文档和默认方案。遇到普通不确定性先查代码和文档，只有会实质改变结果的歧义才暂停询问。
- 复杂任务先说明关键假设、实施步骤和验证方式，然后持续完成授权范围内的实现、集成与验证。
- 产品决策、阶段状态和调研结论写入对应文档，不在本文件维护副本。

## 产品与架构边界

- Daily 是独立的、local-first 的 Electron 桌面客户端。Daily 自己拥有 Workspace、Issue、Stage、Agent、Run、Evidence、Context Package 和 Deliverable。
- Plane 和 Multica 是参考来源。Plane 的 Work Item、状态流和协作交互可借鉴，Multica 的 Issue-Agent 运行方式可借鉴。Plane 只能作为可选连接器，Daily 的核心运行不能依赖 Plane 服务。
- Renderer 只负责界面和用户输入。文件、网络、凭据、子进程和高风险动作必须经过 Electron Main Process 与本地 Runtime。
- 领域模型不依赖第三方适配器。外部连接器负责导入、同步或回写，并处理幂等、断线、权限和版本差异。

## 仓库结构与开发命令

- `apps/desktop/src/renderer` 是界面，`apps/desktop/src/main` 是 Electron 主进程，`apps/desktop/src/preload.ts` 是类型化桥接层。
- `packages/contracts` 保存领域契约，`packages/runtime` 保存本地 Issue、Run、Evidence 和 Context Package，`packages/connectors` 保存工具连接器。
- `packages/plane-adapter` 与 `packages/plane-reuse` 只提供可选 Plane 集成和类型复用，`upstream/plane` 是上游源码快照。
- `npm test` 运行测试，`npm run typecheck` 执行 TypeScript 检查，`npm run build:desktop` 构建桌面端。开发时可运行 `npm --prefix apps/desktop run dev`，仅预览渲染层可运行 `npm --prefix apps/desktop run web`。

## 按需读取文档

- 产品需求与验收以 [`consulting-problem-delivery-prd.md`](consulting-problem-delivery-prd.md) 为准。
- 桌面入口与阶段安排参考 [`desktop-client-implementation-plan.md`](desktop-client-implementation-plan.md)。
- 进程边界参考 [`docs/architecture/desktop-client.md`](docs/architecture/desktop-client.md)。
- Plane 复用边界参考 [`docs/architecture/plane-base.md`](docs/architecture/plane-base.md)。
- 先读取任务直接涉及的章节，不在启动时通读仓库或全部文档。新增长期规则时登记真实入口，避免重复维护。

## 代码与数据规则

- 优先复用职责匹配的现有实现，按业务职责集中数据与行为。先明确数据结构、合法状态和生命周期，再写流程。
- TypeScript 使用 ES Modules、两空格缩进、分号和明确的边界类型。React 组件与类使用 `PascalCase`，函数和变量使用 `camelCase`，测试文件使用 `*.test.ts`。
- 凭据不得进入 Renderer、源码、提交、日志或报告。用户资料、原始文件和本地运行数据按最小必要范围读取，不删除未知文件。
- 保留现有协作者改动，不使用 `reset`、`checkout`、`restore` 或批量进程操作丢弃工作。

## 验证与交付

- 测试必须对应具体行为、状态转换、持久化、适配器契约或安全边界，不测试实现细节的镜像。
- 常规交付前运行 `npm test`、`npm run typecheck`、`npm run build:desktop` 和 `git diff --check`。界面改动还要验证实际交互与失败状态。
- 区分本地模拟、真实服务和目标设备结果，记录环境、输入、步骤、结果和局限。构建通过不能替代实机验收。
- 提交使用简短的 Conventional Commit，例如 `feat: add local issue store`。合并请求说明问题、改动、验证命令和实质限制，界面改动附截图。

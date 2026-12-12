# 仓库协作指南

## 任务理解与执行

- 先从当前请求、已确认决策和直接相关文件确定目标、范围与完成条件，再开始修改。
- 用户最新明确要求优先于历史讨论、旧文档和默认方案。遇到普通不确定性先查代码和文档，只有会实质改变结果的歧义才暂停询问。
- 复杂任务先说明关键假设、实施步骤和验证方式，然后持续完成授权范围内的实现、集成与验证。
- 产品决策、阶段状态和调研结论写入对应文档，不在本文件维护副本。

## 产品与架构边界

- Daily 是面向个人和团队的通用多 Bot Agent 工作台，FDE 是可选专业场景。产品与数据权威以当前 PRD 和 `docs/product-boundary.md` 为准，不以本地原型推定产品边界。
- Plane 和 Multica 仅作为参考产品。Plane 提供 Work Item、状态流和协作交互参考，Multica 提供 Issue、Agent、Run 和 Squad 参考。它们不属于 Daily 的运行依赖。
- Daily 核心流程不要求 Plane 服务、地址、账号或 API Key。没有 Plane 配置时，Daily 必须能完成 Issue、Agent Run、Evidence、Context 审核和 Deliverable。
- Renderer 只负责界面和用户输入。桌面文件、网络及凭据请求经 Main Process 授权；本地和云端执行分别受其 Runtime 的权限与审批约束。
- 领域模型不依赖第三方适配器。外部连接器负责按统一契约读取资料或调用工具，连接器的同步、回写能力必须单独标记为可选集成。

## 仓库结构与开发命令

- `apps/workbench` 是正式 Daily 工作台。仓库根目录的 `npm start` 打开正式桌面窗口，单独启动宿主用 `npm run workbench:host`，测试用 `npm run test:workbench`。[工作台启动与使用](apps/workbench/README.md)
- `apps/desktop` 是 Daily 研究与审计原型，承担 #5 和 #6 的独立 Electron 验收。该目录的 `src/renderer`、`src/main.ts` 和 `src/preload.cts` 分别提供界面、主进程和类型化桥接。原型构建用 `npm run build:desktop`，显式启动用 `npm --prefix apps/desktop start`。
- `packages/contracts` 保存领域契约，`packages/runtime` 保存本地 Issue、Run、Evidence 和 Context Package，`packages/connectors` 保存工具连接器。
- `packages/plane-adapter` 与 `packages/plane-reuse` 属于隔离的 Plane 参考和兼容层，`upstream/plane` 是上游源码快照，不能定义 Daily 核心对象或启动路径。
- `npm test` 运行根级测试，`npm run typecheck` 执行 TypeScript 检查。用 `npm --prefix apps/desktop run web` 可预览原型渲染层。

## 按需读取文档

- 通用产品需求与验收以[主 PRD](docs/product-requirements.md)为准。专业场景另见[FDE 专项 PRD](consulting-problem-delivery-prd.md)。
- 当前实现任务以 [`docs/issue-roadmap.md`](docs/issue-roadmap.md) 为准，状态和优先级只在该文件维护。
- 桌面入口与阶段安排参考 [`desktop-client-implementation-plan.md`](desktop-client-implementation-plan.md)。
- 进程边界参考 [`docs/architecture/desktop-client.md`](docs/architecture/desktop-client.md)。
- 产品边界以 [`docs/product-boundary.md`](docs/product-boundary.md) 为准。Plane 参考和隔离规则见 [`docs/architecture/plane-base.md`](docs/architecture/plane-base.md)。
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

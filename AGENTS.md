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

## 现行规则与读取顺序

先读本机全局 AGENTS 和本文件。开工、恢复与集成前运行 `git rev-parse --show-toplevel`、`git status -sb`、`git worktree list`，核对当前分支、HEAD、未提交内容及总控指定的共同基线。多工作树先从本批任务约定找到规则负责人与活动分支。旧检出、历史聊天、已关闭票和本地可写权限均不能恢复授权。

- [工作台 PRODUCT](apps/workbench/PRODUCT.md)负责产品共识、用户结果与边界导航。[工作台 DESIGN](apps/workbench/DESIGN.md)负责现行界面规则、设计依据、样板与体验验收。两者沿用工作台路径，根目录不另设副本。
- 根目录 `design.md` 属于早期现场原型。`docs/issue-roadmap-pre-v2.md`、路线图历史区、旧设计提案、验收存档、构建物和上游快照只供有目的地回查，排除在日常规则检索、快照及派工依据外。保留旧链接与未明确授权退役的能力。

- 通用产品需求与验收以[主 PRD](docs/product-requirements.md)为准。专业场景另见[FDE 专项 PRD](consulting-problem-delivery-prd.md)。
- [路线图](docs/issue-roadmap.md)顶部现行排期统一维护项目优先级和依赖。GitHub Issue 记录单票范围、验收证据和开闭事实。两处不一致时先核对，不能凭标签、合入记录或旧表认定已交付。
- 桌面实现边界参考 [`desktop-client-implementation-plan.md`](desktop-client-implementation-plan.md)。
- 进程边界参考 [`docs/architecture/desktop-client.md`](docs/architecture/desktop-client.md)。
- 产品边界以 [`docs/product-boundary.md`](docs/product-boundary.md) 为准。Plane 参考和隔离规则见 [`docs/architecture/plane-base.md`](docs/architecture/plane-base.md)。
- 先读取任务直接涉及的章节，不在启动时通读仓库或全部文档。新增长期规则时登记真实入口，避免重复维护。

## 授权与多线程协作

- 按全局约定分流。方向不清用 `grill-me`，核心界面或快速演进交互按 [设计准入与证据](apps/workbench/DESIGN.md#设计准入与证据) 使用 `product-design-research`。共享规则由获授权的总控通过 `project-authority-harness` 增量维护。评审、样板确认、规则落盘、业务开发和对外操作分别核对授权。已明确批准的范围无需重复询问。普通局部修复直接验证。
- 只有能分别交付、写入文件不重叠、验收不依赖未决事项且值得并行时才拆线。共同修改同一文件或状态机时交给唯一负责人或串行交接。总控统一负责共享规则、契约、编排、集成和回退。执行者只提交约定范围的改动与带证据的变更建议。
- 多线程任务在派工消息或 Issue 写清下表，已有明确清单可直接引用。短任务不另建文档。

| 核对项 | 交接内容 |
|---|---|
| 依据 | 票号、用户结果、负责人、分支与工作树、共同提交、适用文档及章节 |
| 写入 | 独占文件、禁止范围、共享文件归属、依赖与阻塞、允许的外部动作 |
| 验收 | 输入、实际执行者、可取回的结果、失败恢复、最小测试、证据类别与回退 |
| 回执 | 实际差异、命令和结果、首次失败、复测、未验项、风险与共享规则偏差 |

- 依赖易变的共享条款且需自动比对时才取相关章节快照。其他任务按提交与章节核对。规则含义变化只暂停依赖方，总控列明受影响路径、变更和重读位置。执行者复核已有差异、测试与回退后回执，原目标失效则替换任务。排版或无关提交无需重派。明确暂停仍须用户解除。
- 集成前核对依据是否仍有效、文件归属、真实差异及联测结果。过期任务即使通过测试也不可直接采用。不得自动合并、变基、推送、安装、重启历史任务或清理其他工作树。
- 替换入口时指定对用户结果负责的负责人。逐项核对旧调用方、命名、深链、快捷键、迁移数据、回退逻辑和测试。保留兼容时注明边界和退出条件，授权退役后以新路径可用和旧路径退出的两组证据验收。

## 代码与数据规则

- 优先复用职责匹配的现有实现，按业务职责集中数据与行为。先明确数据结构、合法状态和生命周期，再写流程。
- 正式工作台沿用 Electron、原生页面脚本、现有 ESM/CJS 边界和 `*.test.mjs`，交互脚本沿用工作台 test 目录约定。TypeScript 包和研究原型使用 ES Modules、两空格缩进、分号和明确的边界类型。React 组件与类使用 `PascalCase`，函数和变量使用 `camelCase`，对应测试使用 `*.test.ts`。
- 凭据不得进入 Renderer、源码、提交、日志或报告。用户资料、原始文件和本地运行数据按最小必要范围读取，不删除未知文件。
- 保留现有协作者改动，不使用 `reset`、`checkout`、`restore` 或批量进程操作丢弃工作。

## 验证与交付

- 测试必须对应具体行为、状态转换、持久化、适配器契约或安全边界，不测试实现细节的镜像。
- 仅改规则文档时核对归属、链接、引用、差异与受影响的规范测试。常规代码交付前运行 `npm test`、`npm run typecheck`、`npm run build:desktop` 和 `git diff --check`。工作台变更另跑 `npm run test:workbench` 和相关用户路径。界面从正式入口核实实际结果与失败恢复，按 DESIGN 留证。不得通过删减断言、吞错或模拟成功放行。
- Windows 候选验收另跑 `npm --prefix apps/workbench run build:win`。指向同一候选包验证，使用隔离档案、合成数据和空的历史扫描目录。记录提交、未提交差异、版本、渠道、包摘要、实际进程路径及关键资源核对结果。分别列明源码、便携包、安装版和运行版，无法对应时标未验证。付费调用、外发、升级或回退用户安装按明确授权执行。
- 区分本地模拟、真实服务和目标设备结果，记录环境、输入、步骤、结果和局限。构建通过不能替代实机验收。
- 提交使用简短的 Conventional Commit，例如 `feat: add local issue store`。合并请求说明问题、改动、验证命令和实质限制，界面改动附截图。

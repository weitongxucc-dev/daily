# Daily 实现 Issue 清单

## 使用规则

本文档是当前实现任务的本地索引。PRD 定义产品目标和验收，`docs/product-boundary.md` 定义 Daily 与 Plane、Multica 的关系，GitHub Issue 是执行状态和协作入口。编号与 GitHub Issue 一一对应，状态变更需要同步更新两处。

状态只使用四种值：`已完成`、`进行中`、`待开始`、`搁置`。实现任务完成后补充验证命令和提交引用，再更新状态。

## P0 核心闭环

| 编号 | 状态 | 任务 | 完成条件 |
| --- | --- | --- | --- |
| [DAILY-001](https://github.com/weitongxucc-dev/daily/issues/1) | 已完成 | 隔离 Plane 兼容代码 | Daily 核心 contracts、runtime、preload 和默认 Renderer 不依赖 Plane。Plane 代码移入明确的可选边界，或经过单独评审后移除。无 Plane 配置时核心测试和桌面启动均通过。 |
| [DAILY-002](https://github.com/weitongxucc-dev/daily/issues/2) | 进行中 | 接入真实 Agent Provider | `Agent.instructions`、`model`、预算和审批策略进入真实执行链路。单 Agent Run 能调用一个可配置模型或本地 Provider，并将输出转成带来源的 Evidence。 |
| [DAILY-003](https://github.com/weitongxucc-dev/daily/issues/3) | 进行中 | 以本地 Workspace 数据替代演示数据 | Renderer 不再把硬编码 Issue、项目、阶段和进度作为默认权威。空工作区、已有数据和重启恢复均显示真实本地状态。 |
| [DAILY-004](https://github.com/weitongxucc-dev/daily/issues/4) | 进行中 | 完善 Issue 生命周期和自定义类型 | 支持状态转换、阶段移动、自定义字段、完成条件、父子 Issue 和关系的读取、编辑与持久化。用户创建的 Issue Type 能在完整流程中生效。 |
| [DAILY-005](https://github.com/weitongxucc-dev/daily/issues/5) | 进行中 | 完成研究到交付的上下文传递 | 研究 Issue 的已审核 Context Package 可以创建下游 Solution Issue，来源 Issue、Evidence、Context 和 Deliverable 可互相追溯。单 Agent 和 Squad 两条路径使用同一套契约。 |
| [DAILY-006](https://github.com/weitongxucc-dev/daily/issues/6) | 进行中 | 落实审批、取消和失败恢复 | Connector 的 `requiresApproval`、Agent 高风险动作和写入动作在 Runtime 中真正阻断或等待审批。单 Agent 与 Squad 的失败、取消、重试状态在桌面端可操作且不产生重复副作用。 |

## P1 连接器和交付能力

| 编号 | 状态 | 任务 | 完成条件 |
| --- | --- | --- | --- |
| [DAILY-007](https://github.com/weitongxucc-dev/daily/issues/7) | 待开始 | MCP Connector Gateway | 支持连接器注册、能力发现、凭据边界、健康检查、超时、取消和 Evidence 映射。桌面端能配置并查看 MCP Connector。 |
| [DAILY-008](https://github.com/weitongxucc-dev/daily/issues/8) | 待开始 | 研究资料连接器 | 在 Local Files 基础上补齐访谈转录、文档、行业研究和企业知识库的输入路径。每种来源都保存原始引用、覆盖范围、限制和未知项。 |
| [DAILY-009](https://github.com/weitongxucc-dev/daily/issues/9) | 进行中 | 软件开发交付连接器 | GitHub 从只读研究扩展到分支、PR、CI 和测试结果。写入动作经过审批，结果形成 Artifact、Verification 和 Audit。 |
| [DAILY-010](https://github.com/weitongxucc-dev/daily/issues/10) | 进行中 | 多项目与桌面工作区管理 | 支持选择 Workspace、Project 和 Stage，不再固定使用第一个项目。路径授权、配置恢复和迁移覆盖多个项目。 |
| [DAILY-011](https://github.com/weitongxucc-dev/daily/issues/11) | 进行中 | 桌面真实验收和回归套件 | 增加 Electron 主进程、Preload、Renderer 和本地文件边界的最小 smoke 测试，覆盖新建 Issue、Run、审核、交付导出和失败状态。 |
| [DAILY-012](https://github.com/weitongxucc-dev/daily/issues/12) | 待开始 | 交付物扩展 | 在 Markdown 稳定后再增加 Docx、PDF 或 PPTX，并保持 Evidence、Context Package、版本和审计关系。 |

## 搁置事项

| 编号 | 状态 | 任务 | 重新启动条件 |
| --- | --- | --- | --- |
| DAILY-013 | 搁置 | Plane 导入、同步、Webhook 和回写 | 完成独立产品评审、许可证审计、安全边界、对象映射和独立验收。它不进入 Daily MVP 或默认用户路径。 |
| DAILY-014 | 搁置 | 移动端、客户门户和大规模远程 Runtime | 桌面端核心闭环稳定，并完成权限、数据迁移和真实客户场景验证。 |

## 已完成基础

- `DAILY-101` 本地 Workspace、Project、Stage、Issue Type 和 Issue Store。
- `DAILY-102` Run、Evidence、Context Package 和 Markdown Deliverable 的本地持久化。
- `DAILY-103` Agent Registry、单 Agent Run、Squad Run、恢复、重试和取消基础能力。
- `DAILY-104` REA CLI 配置、健康检查、Evidence 协议和失败状态。
- `DAILY-105` GitHub 只读研究入口、Context 冲突审核和桌面端 IPC 桥接。
- `DAILY-106` Plane 从核心 contracts、Runtime、Main、Preload 和默认 Renderer 移出，保留在隔离的可选兼容包中。

## 推荐顺序

```text
DAILY-001 → DAILY-003 → DAILY-004
→ DAILY-002 → DAILY-005 → DAILY-006
→ DAILY-007 / DAILY-008 / DAILY-009
→ DAILY-010 / DAILY-011 → DAILY-012
```

每个 Issue 都应绑定代码入口、验收步骤和验证结果。没有真实使用路径或验收证据的任务保持“进行中”。

DAILY-002 当前已完成 Agent 元数据从本地 Registry 经 Runtime、ConnectorContext 传入 REA CLI JSON 请求，Agent 管理界面也支持填写模型和最大 Token 预算。提交 `3050c2b` 已通过 `npm run typecheck`、`npm test`、`npm run build:desktop`。2026-12-06 通过 `npx rea-agents@7.0.0` 完成版本探测、真实最小 JavaScript 目标分析和 Daily Runtime 端到端 Run，REA CLI 的进度 NDJSON 与 `summary` 结果也已纳入适配层解析。实际 Daily 桌面源码的完整分析和 Electron 场景仍待验收，因此保持“进行中”。

DAILY-003 当前已移除 Renderer 的硬编码 Issue、项目、阶段计数和演示进度，启动时读取本地 Workspace 与 Issue Store，并为空工作区显示可操作的空状态。提交 `307aad6` 已通过 `npm run typecheck`、`npm test`、`npm run build:desktop`。真实 Electron 重启恢复仍需在目标设备进行一次人工验收，因此保持“进行中”。

DAILY-004 当前已加入状态转换校验、自定义字段类型与必填校验、同项目父 Issue 约束、Issue Type 完成条件持久化，以及桌面端状态选择。提交 `29358ab` 已通过 `npm run typecheck`、`npm test`、`npm run build:desktop`，并将 P0.3 验收测试纳入 `npm test`。完整字段编辑、父子关系编辑和关系视图仍待补齐，因此保持“进行中”。

DAILY-005 当前已校验来源 Issue、Context Package 的 sourceIssueIds 和目标 Project，Solution Issue 会继承正确的 Project、Solution Type、末阶段和 Context Package 关系，并记录 `issue.created` Audit。提交 `eb835b0` 已通过 `npm run typecheck`、`npm test`、`npm run build:desktop`。下游 Issue 的完整交互追踪和 Squad 汇总验收仍待补齐，因此保持“进行中”。

DAILY-011 当前已新增 `docs/desktop-smoke-test-plan.md`，明确真实 Electron、Node 模拟和构建检查的证据边界，并覆盖空工作区、Issue、Run、审核、导出、失败、取消、重启读取和 IPC sender。提交 `33bd9f0` 已推送。2026-12-06 的真实 Electron 验收未执行，当前环境缺少 Electron 二进制，Orca 也没有可用的 macOS 原生 GUI 驱动，构建和 Node 回归均已通过。验收记录见 `docs/desktop-smoke-report-2026-12-06.md`，因此保持“进行中”。

DAILY-009 当前已补齐 GitHub 写入连接器的真实 HTTP Transport，支持创建分支、创建 Pull Request 和读取 CI Checks。写入能力继续通过 Connector `requiresApproval` 进入 Runtime 审批链，Pull Request 和 Checks 输出会转换为 Evidence。本轮新增 `JsonFileArtifactStore` 和 `JsonFileVerificationStore`，支持原子持久化、幂等创建、按 Issue 查询和跨实例恢复，并接入 DailyRuntime、IPC 和 `npm test`。完成 Run 会写入 Artifact，Checks 会生成 Verification 和 Audit，`github-delivery.test.ts` 覆盖审批后分支创建和 Artifact 审计。GitHub delivery 的真实端到端 UI 验收仍待实现，因此保持“进行中”。

DAILY-011 当前已抽取主进程 IPC sender 校验函数，新增可信窗口、未知 WebContents 和窗口未建立三种 Node 回归检查，并接入 `npm test`。该检查验证 sender 比较规则，真实 Electron 第二窗口调用仍待目标设备验收，因此保持“进行中”。

DAILY-010 当前已支持在桌面端选择当前 Project，Issue、Issue Type、Stage 统计和新建 Issue 会按当前 Project 过滤或写入。提交 `5004d34` 完成项目选择，提交 `2d47191` 将当前 Project 写入 `workspace-config.json` 并在重启后恢复。跨项目路径授权、数据迁移和更完整的项目隔离验收仍待补齐，因此保持“进行中”。

DAILY-004 和 DAILY-005 已新增独立回归测试 `packages/runtime/src/issue-lifecycle-traceability.test.ts`，覆盖自定义字段、状态转换、父 Issue、Context Package、Solution Issue、Audit 和重启持久化。提交 `0f96375` 已推送，`npm test` 已包含该测试。

DAILY-006 当前已加入 Connector `requiresApproval` 的 Runtime 审批门、敏感输入和错误信息脱敏、审批后的单 Agent 继续执行，以及桌面端 `run:approve` IPC 和 `Approve and resume` 操作。提交 `1c48c76`、`cfb5fe7` 和 `0bce50a` 已通过 `npm run typecheck`、`npm test`、`npm run build:desktop`。提交 `c87cbdb` 新增 `pending-runs.json` 持久化和重启后的审批恢复，提交 `b87059e` 补齐 Squad 子 Run 审批暂停、取消、重试和幂等回归测试。Connector 自身声明的审批要求不会被 Agent 默认设置绕过。Squad 的跨进程自动续跑和真实 Electron 操作仍待验收，因此保持“进行中”。

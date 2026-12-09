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
| [DAILY-007](https://github.com/weitongxucc-dev/daily/issues/7) | 进行中 | MCP Connector Gateway | 支持连接器注册、能力发现、凭据边界、健康检查、超时、取消和 Evidence 映射。桌面端能配置并查看 MCP Connector。（已完成基础 `McpConnectorRegistry` 与网关状态暴露，待接入 `DailyRuntimeService` 与桌面配置） |
| [DAILY-008](https://github.com/weitongxucc-dev/daily/issues/8) | 待开始 | 研究资料连接器 | 在 Local Files 基础上补齐访谈转录、文档、行业研究和企业知识库的输入路径。每种来源都保存原始引用、覆盖范围、限制和未知项。 |
| [DAILY-009](https://github.com/weitongxucc-dev/daily/issues/9) | 进行中 | 软件开发交付连接器 | GitHub 从只读研究扩展到分支、PR、CI 和测试结果。写入动作经过审批，结果形成 Artifact、Verification 和 Audit。 |
| [DAILY-010](https://github.com/weitongxucc-dev/daily/issues/10) | 进行中 | 多项目与桌面工作区管理 | 支持选择 Workspace、Project 和 Stage，不再固定使用第一个项目。路径授权、配置恢复和迁移覆盖多个项目。 |
| [DAILY-011](https://github.com/weitongxucc-dev/daily/issues/11) | 进行中 | 桌面真实验收和回归套件 | 增加 Electron 主进程、Preload、Renderer 和本地文件边界的最小 smoke 测试，覆盖新建 Issue、Run、审核、交付导出和失败状态。 |
| [DAILY-012](https://github.com/weitongxucc-dev/daily/issues/12) | 待开始 | 交付物扩展 | 在 Markdown 稳定后再增加 Docx、PDF 或 PPTX，并保持 Evidence、Context Package、版本和审计关系。（P2，不作为首版条件） |

## P0–P1 架构校准、UI 重构与运营基座（2026-12-08 评审新增）

| 编号 | 状态 | 任务 | 完成条件 |
| --- | --- | --- | --- |
| [DAILY-013](https://github.com/weitongxucc-dev/daily/issues/13) | 进行中 | 修复待审批执行脱敏、ConnectorCall 持久化与显式拒绝审批流 | 修复 `pending-runs.json` 明文输入风险；新增 `ConnectorCallStore` 写入 `Run.connectorCallIds`；补齐显式 `rejectApproval` 与审计；将 `github.test.ts` 与 `coordinator.approval.test.ts` 纳入 `npm test`。 |
| [DAILY-014](https://github.com/weitongxucc-dev/daily/issues/14) | 进行中 | 补齐 PRD 一级领域对象（Engagement / Problem / Hypothesis / Decision / SolutionSpace）与存储层 | 在 `packages/contracts` 与 `packages/runtime` 补齐缺失的一级对象、Store 与状态规则；落实三层完成态隔离（A5）、反证不覆盖（A2）及 Hypothesis 采纳/驳回原因结构化记录。 |
| [DAILY-015](https://github.com/weitongxucc-dev/daily/issues/15) | 进行中 | 重构桌面端 UI 对齐 v5/v4 浅色工作台并清除假控件与样式缺陷 | 拆分 `App.tsx`、对齐 v5/v4 浅色极简中文界面、清除所有死按钮与硬编码演示态、补齐缺失 CSS 与可读字号、默认折叠 RunConsole、新增独立 Toast 与修复审批目标错位。 |
| [DAILY-016](https://github.com/weitongxucc-dev/daily/issues/16) | 待开始 | 打通 A1–A2 真实 AI 参谋诊断链路与委派协同逻辑 | 接入真实可配置 LLM 诊断 Provider、异构现场资料导入与原文锚点定位、MCP 接入主运行链，以及指派即委派、依赖解阻与 `@Reviewer` 协助 Run。 |
| [DAILY-017](https://github.com/weitongxucc-dev/daily/issues/17) | 待开始 | 落地 Supabase 云端权威数据层与本地/云端双 Runtime 架构 | 按云端设计文档执行 Stage 0–Stage 5：Store 异步化与契约测试、Postgres Schema + RLS、Auth & Realtime、只读缓存与 outbox、托管云端 Runtime。 |
| [DAILY-018](https://github.com/weitongxucc-dev/daily/issues/18) | 进行中 | 建立内部 FDE 运营体系（试点 SOP、效果指标埋点、模板资产化与数据合规治理） | 输出 `docs/operations/` 下的试点与指标埋点契约、数据分级脱敏与合规治理 SOP、方法论 Playbook 资产化与灰度发布/诊断上报规范。 |

## 搁置事项

| 编号 | 状态 | 任务 | 重新启动条件 |
| --- | --- | --- | --- |
| SHELVED-01 | 搁置 | Plane 导入、同步、Webhook 和回写（原本地占位 DAILY-013） | 完成独立产品评审、许可证审计、安全边界、对象映射和独立验收。它不进入 Daily MVP 或默认用户路径。 |
| SHELVED-02 | 搁置 | 移动端、客户门户和大规模远程 Runtime（原本地占位 DAILY-014） | 桌面端核心闭环稳定，并完成权限、数据迁移和真实客户场景验证。 |

## 已完成基础

- `DAILY-101` 本地 Workspace、Project、Stage、Issue Type 和 Issue Store。
- `DAILY-102` Run、Evidence、Context Package 和 Markdown Deliverable 的本地持久化。
- `DAILY-103` Agent Registry、单 Agent Run、Squad Run、恢复、重试和取消基础能力。
- `DAILY-104` REA CLI 配置、健康检查、Evidence 协议和失败状态。
- `DAILY-105` GitHub 只读研究入口、Context 冲突审核和桌面端 IPC 桥接。
- `DAILY-106` Plane 从核心 contracts、Runtime、Main、Preload 和默认 Renderer 移出，保留在隔离的可选兼容包中。

## 下一轮实施与验收顺序

现有编号保留其真实执行状态。本地原型的回归证据可复用，但不能据此关闭 [PRD](../consulting-problem-delivery-prd.md) 的 A1–A7。以下缺口尚需拆成独立执行 Issue，不代表已开发或已创建远端任务。

| 验收 | 下一步与现有任务的关系 |
| --- | --- |
| A1–A2 | 优先用同一客户案例跑通材料导入、带原文的追问、反证修订与 FDE 确认。复用 DAILY-002、008；补独立 Problem 与参谋建议的生命周期。 |
| A3、A7 | 补 Engagement、Solution Space、Supabase 身份与资料隔离；复用 DAILY-004、005 的上下文交接，在两台设备查回同一证据。 |
| A4 | 补指派触发、依赖解阻、独立托管云端执行；复用 DAILY-006、013、016、017 的审批与恢复。首版双 Runtime 不等于 SHELVED-02 搁置的大规模远程调度。 |
| A5–A6 | 复用 DAILY-009 的 PR、CI 与版本记录；补原 Problem 的业务验收、反馈与重开。用 DAILY-011 在真实 Electron 中验收同一个案例。 |

项目恢复、连接器和其他回归按其服务的验收路径安排，不把本地存储或导出格式扩展当成首版目标。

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

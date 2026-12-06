# 桌面客户端实施计划

当前实现任务和优先级以 [`docs/issue-roadmap.md`](docs/issue-roadmap.md) 为准。本文件保留桌面架构和历史阶段计划，Sprint 小节不作为独立任务清单。

## 1. 目标

构建一个 Desktop-first 的通用问题解决客户端，先跑通软件开发垂直切片，再在相同协议上验证咨询交付切片。

## 2. 第一条可运行链路

~~~text
Daily Issue
→ Agent Run
→ MCP / REA Evidence
→ Context Package
→ Implementation Issue
→ GitHub branch / PR
→ CI / Test Verification
→ Deliverable
~~~

## 3. 客户端 V0

### 3.1 窗口结构

- 顶部：项目切换、全局搜索、命令入口、同步状态。
- 左侧：Home、Projects、Inbox、Agents、Sources、Deliverables。
- 中央：Issue、Problem Canvas、Evidence、Diff 或 Deliverable。
- 右侧：Context Package、Agent、权限、审批和 Run 摘要。
- 底部：Run Console、Terminal、REA、Git 和测试日志。

### 3.2 五个核心页面

- Project Overview
- Issue Workspace
- Evidence Viewer
- Agent Run Drawer
- Deliverable Preview

## 4. 建议技术边界

### 4.1 Renderer

负责界面展示和用户输入。不能直接访问文件系统、凭证、任意网络或本地进程。

### 4.2 Main Process

负责窗口、实例连接、IPC、路径授权、导航白名单、本地进程监督和高风险动作确认。

### 4.3 Local Runtime

负责 REA、MCP、Git、测试和本地 Agent。每个 Run 使用项目目录白名单、工具白名单、凭证隔离和网络出口策略。

### 4.4 隔离的外部兼容层

Plane Adapter 和其他外部适配器不属于 Daily 核心运行路径。Plane API、OAuth、Webhook、Issue、评论、状态和关系同步只作为未来单独评审的兼容方案。Daily 不依赖 Plane 运行，适配器也不能改变本地领域对象的生命周期。

### 4.5 Domain Service

负责本地 Evidence、Context Package、Problem、Hypothesis、Decision、Agent Run、审计和交付血缘。

## 5. 核心对象

~~~text
DailyWorkspace
DailyIssue
Agent
Runtime
Run
ConnectorCall
Evidence
EvidenceBundle
ContextPackage
Artifact
Verification
~~~

Run 至少保存：

- input_context_digest
- agent_id
- runtime_id
- connector_call_ids
- output_evidence_ids
- idempotency_key
- parent_run_id

Evidence 至少保存：

- source_ref
- target_digest
- provider_version
- normalized_result
- raw_result_ref
- coverage
- limitations
- unknowns

## 6. 事件和状态

### 6.1 Run 状态

~~~text
deferred → queued → dispatched → running → awaiting_approval → completed
running → failed / cancelled / blocked / superseded
~~~

### 6.2 关键事件

~~~text
run.queued
run.started
run.awaiting_approval
run.completed
run.failed
evidence.created
evidence.approved
evidence.superseded
github.pr.created
github.ci.completed
github.pr.merged
~~~

### 6.3 可恢复性

- Run 创建必须幂等。
- Connector 重试不能创建重复 Run。
- 外部 Connector 断连时事件进入本地持久化队列。
- 恢复后按事件顺序补偿 Connector 调用。
- 运行中断时保存部分 Evidence 和日志。
- 进程清理失败时保留资源所有权和重试信息。

## 7. Connector Contract

每个 Connector 必须声明：

- capabilities
- input_schema
- output_schema
- read_write_scope
- credential_principal
- data_locality
- runtime_requirements
- pagination
- cancellation
- evidence_production
- approval_requirement

首批 Connector：

1. MCP Gateway
2. REA
3. GitHub
4. Git 和测试命令
5. 文件和文本解析

## 8. 开发顺序与状态

### 当前实现状态

已完成：

- Electron 外壳、IPC sender 校验和本地 Runtime Facade。
- Daily 本地 Workspace、Project、Stage、Issue Type 和 Issue Store。
- Run、Evidence、Context Package 的本地持久化。
- 单 Agent Coordinator 和可验证的 Run 状态链路。
- Local Files Connector，可读取授权工作区中的文本文件并生成带来源的 Evidence。
- 动态 Issue 创建、Issue Type 选择、Evidence Viewer 和 Run Console。

部分完成：

- Plane Adapter 和 Plane Reuse 已存在，但属于隔离的参考与兼容代码，不计入核心进度。
- REA、MCP 和 GitHub 已有契约、运行入口或 Mock，真实 Transport 仍按连接器路线推进。
- Context Package 已能生成，审核、版本比较和过期检测按当前 PRD 推进。

### Sprint 1

- 定义 TypeScript / Zod 对象和事件 Schema。
- 定义 Run 状态机和幂等规则。
- 完成 Electron 外壳技术验证。
- 完成本地 Run Store 和 Event Log。

### Sprint 2

- 完成 Daily 本地 Issue Store。
- 完成 Connector Gateway 和统一失败状态。
- 完成本地 Evidence、Context Package 和 Deliverable 入口。
- 显示 Run、审批和交付状态。

### Sprint 3

- 完成 MCP Gateway。
- 将 Local Files Connector 扩展为真实 MCP / REA Connector。
- 保存 Evidence Bundle。
- 展示 Evidence Viewer 和 Run Console。

### Sprint 4

- 完成 GitHub branch、PR 和 CI Connector。
- 完成 Diff 和测试结果展示。
- 跑通软件开发垂直切片。

### Sprint 5

- 完成访谈文本 Connector。
- 完成 Interview Analysis Issue Type。
- 完成 Context Package 审核。
- 生成带引用的 Markdown 方案。

## 9. 验收标准

- 新用户 10 分钟内可以创建 Issue、启动 Run、查看 Evidence 和审核结果。
- 软件流程可以从 Daily Issue 产出 GitHub PR 和测试结果，Daily 本地对象保持完整闭环。
- 咨询流程可以从访谈资料产出带引用的 Markdown。
- 所有关键结论都可以回到来源。
- Run 状态、审批、失败和重试在客户端可见。
- Renderer 无法直接访问本地凭证和任意文件路径。
- REA 结果保存版本、Provider、目标 Digest、Coverage、Limitations 和 Unknowns。

## 10. 暂缓事项

- 移动端。
- 完整多 Agent 自由并行。
- 客户门户。
- PPTX 自动设计。
- 复杂知识图谱。
- 全自动生产环境变更。

# 桌面客户端实施边界

[主 PRD](docs/product-requirements.md)规定通用行为，[专项 PRD](consulting-problem-delivery-prd.md)规定选装 FDE 的企业交付。排期见[路线图](docs/issue-roadmap.md)。

## 窗口与用户入口

正式入口为 apps/workbench。左侧选择模块和会话，中间处理消息或当前材料，右侧按需打开话题、原件或运行摘要。用户可从私信选一个助手，也可在群聊确认分工。查看交付不要求建事项。原型的项目列表和执行控制台不得作为默认入口。

## 技术边界

### Renderer

负责界面展示和用户输入。不能直接访问文件系统、凭证、任意网络或本地进程。

### Main Process

负责窗口、实例连接、IPC、路径授权、导航白名单、本地进程监督和高风险动作确认。

### Local Runtime

负责 REA、MCP、Git、测试和本地 Agent。每个 Run 使用项目目录白名单、工具白名单、凭证隔离和网络出口策略。

### 隔离的外部兼容层

Plane Adapter 和其他外部适配器不属于 Daily 核心运行路径。Plane API、OAuth、Webhook、Issue、评论、状态和关系同步只作为未来单独评审的兼容方案。Daily 不依赖 Plane 运行，适配器也不能改变本地领域对象的生命周期。

### Domain Service

本机宿主保存权威领域数据与执行记录。用户按空间启用同步。跨设备执行单独授权，设备凭据始终留在源节点。

## 核心对象

~~~text
DailyWorkspace
Engagement / Problem / Solution Space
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

## 事件和状态

### Run 状态

~~~text
deferred → queued → dispatched → running → awaiting_approval → completed
running → failed / cancelled / blocked / superseded
~~~

### 关键事件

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

### 可恢复性

- Run 创建必须幂等。
- Connector 重试不能创建重复 Run。
- 外部 Connector 断连时事件进入本地持久化队列。
- 恢复后按事件顺序补偿 Connector 调用。
- 运行中断时保存部分 Evidence 和日志。
- 进程清理失败时保留资源所有权和重试信息。

## Connector Contract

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

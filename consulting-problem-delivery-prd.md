# 通用问题解决与交付工作台 PRD

## 1. 文档信息

- 文档状态：Draft
- 版本：0.2
- 日期：2026-12-03
- 产品名称：Daily
- 工作名称：通用问题解决与交付工作台
- 英文定位描述：Problem-to-Delivery Workbench
- 产品形态：Desktop-first，移动端暂不规划
- 基础平台：Daily-first。Plane 和 Multica 仅作为参考产品，外部连接器按独立契约接入
- Agent 执行层：自建 Orchestrator，兼容 OpenBot、Multica、REA 和其他 MCP Runtime
- 权威边界：见 [`docs/product-boundary.md`](docs/product-boundary.md)

## 2. 文档变更摘要

本版本对产品方向做了四项调整。

1. 产品保持通用定位，同时以软件开发、咨询、研究和服务产品开发作为场景包。
2. 产品主线从“Issue 自动化”扩展为“目标、问题、证据、判断、决策和交付”。
3. REA 被纳入 Connector 和 Evidence Contract 设计，作为软件分析场景的首个深度连接器。
4. Daily 自己负责项目、阶段、Issue、领域对象、证据链、Agent Run 和交付血缘。Plane 不进入当前核心链路，相关适配代码只作为隔离的未来集成候选。

## 3. 产品摘要

团队在软件开发、咨询、研究和服务产品开发中都会经历相似过程。工作从模糊目标和大量资料开始，经过问题拆解、证据收集、假设验证、方案设计、执行和审核，最终形成代码、报告、路线图或客户系统变更。

本产品将这些工作组织为可追踪的闭环。

~~~text
目标
→ 问题
→ 资料与证据
→ 假设与判断
→ Issue 执行
→ 决策与审批
→ 方案或实现
→ 交付物
→ 反馈与复盘
~~~

产品为每个 Issue 提供可选的单智能体、多智能体或人工协作模式。用户可以定义 Issue 类型、字段、输入输出结构、完成条件、Agent、Skill、工具、审批规则和工作流。

软件开发和咨询的差异由场景包承担。平台核心保持一致。

## 3.1 产品形态约束

当前阶段的主要产品是桌面客户端。客户端承担用户工作入口、本地项目访问、Agent 控制、运行日志、Evidence 查看、Terminal 和交付物操作。

移动端暂不纳入产品范围。Daily 的首版工作区、领域数据和 Agent Runtime 运行在桌面客户端本地。Web 服务和外部系统只作为可选协作、同步和远程 Runtime 能力存在。

桌面客户端需要支持 macOS、Windows 和 Linux 的可行部署路径。首个实现可以复用 Electron 生态和本地 Node 工具链。Plane Desktop 的外壳只作为研究材料，Daily 不以 Plane Desktop 或 Plane 服务为基础。

客户端的主要区域包括：

- 工作区和项目导航。
- Issue、Problem 和 Evidence 工作区。
- Agent、Squad 和 Run 控制面板。
- 本地文件、代码、Terminal 和测试面板。
- Deliverable 和审批面板。

客户端可以选择连接 GitHub、REA、MCP 和用户自定义 Connector。没有外部服务时，Daily 仍可以使用本地 Issue、资料和 Agent Runtime 完成工作。Plane 不属于当前默认入口。敏感项目可以将全部资料和 Runtime 保留在本机或客户内网。

### 3.2 V0 桌面交互

V0 采用单窗口三栏工作台。

- 顶部区域用于项目切换、全局搜索、命令入口和同步状态。
- 左侧导航包含 Home、Projects、Inbox、Agents、Sources 和 Deliverables。
- 中央区域根据当前对象展示 Issue、Problem Canvas、Evidence、代码 Diff 或交付文档。
- 右侧抽屉展示 Context Package、负责人、Agent 或 Squad、权限、审批和 Run 摘要。
- 底部可展开 Run Console。软件场景显示 Terminal、REA、Git 和测试。咨询场景显示转录、引用和 Evidence。

V0 只实现 Project Overview、Issue Workspace、Evidence Viewer、Agent Run Drawer 和 Deliverable Preview 五个主要界面。复杂配置进入高级页面。

V0 的多 Agent 只展示计划和交接。自由并行、复杂协作图和大规模 Squad 延后到核心单 Agent 链路稳定后实现。

## 4. 产品定位

### 4.1 定位

面向需要处理复杂问题的团队的证据驱动问题解决与交付平台。

### 4.2 产品价值

- 把模糊目标拆解为可执行的问题和 Issue。
- 让每个判断都能回溯到资料、数据、代码或客户确认。
- 让 Agent 以可控的权限、工具和 Runtime 执行工作。
- 让研究结果、软件实现和客户交付使用同一套上下文传递机制。
- 将成功的方法沉淀为可复用的 Issue 类型、Skill 和场景包。
- 保存每次执行、审批、工具调用、结果和变更的完整链路。

### 4.3 产品边界

产品覆盖五层能力。

| 层级 | 核心对象 | 说明 |
| --- | --- | --- |
| 目标层 | Objective、Outcome、Constraint | 描述为什么做、做到什么程度以及有哪些限制 |
| 问题层 | Problem、Hypothesis、Decision | 描述需要理解、验证和决定的内容 |
| 证据层 | Source、Evidence、Context Package | 保存资料、观察、推断、未知项和引用 |
| 执行层 | Issue、Agent、Skill、Run、Workflow | 组织人和 Agent 完成工作 |
| 交付层 | Deliverable、Artifact、Change、Feedback | 形成报告、代码、PR、路线图或客户系统变更 |

### 4.4 核心差异

普通项目管理系统主要记录任务和进度。普通 Agent 平台主要记录对话和工具调用。本产品把问题、证据、判断、执行和交付物连接成一条可验证的链路。

## 5. 研究结论

### 5.1 Plane 的参考观察

Plane 当前提供 REST API v2、工作区级 Webhooks、OAuth、MCP Server 和自托管能力。Webhooks 使用事件 ID、投递 ID、上一版本属性和 HMAC 签名。这些能力只作为参考资料，不能把 Plane API、服务或 Work Item 同步写入 Daily 当前 MVP。

Plane 的项目、阶段、工作项、评论、关系、权限和基础团队协作交互可供 Daily 研究。Daily 仍由本地领域层保存证据、上下文包、决策血缘和 Agent Run。

### 5.2 Multica 的可用设计

Multica 将 Issue、Agent、Runtime 和 Run 分开建模。Issue 保存目标、状态、讨论和交付物。Run 保存一次具体执行。Squad 由 Leader 先路由成员。Workflow 状态可以触发 Agent 或成员交接。Skill 用于封装可复用方法和材料。这个模型适合本产品的执行层。

Multica 还验证了以下产品行为。

- 将 Agent 分配给 Issue 可以直接创建 Run。
- Agent 被 @mention、工作流交接或自动化触发时才产生新的 Run。
- 运行失败、审核拒绝和上下文补充都应该保留历史 Run。
- Agent 的权限、Runtime 的可用性和 Run 的执行状态需要独立展示。
- 多智能体应优先采用 Leader 路由，避免所有成员自动并行。

### 5.3 OpenBot 的可用设计

OpenBot 将 Bot 的能力拆成 Conversations、Routines、Memory、Skills、Apps、Computer、Approvals 和 Activity。这个拆分可以帮助本产品区分对话入口、定时任务、记忆、方法、外部系统、执行环境、审批和审计。

OpenBot 的核心设计适合作为 Agent 产品的交互参考。平台仍然需要自己的领域模型和权限边界。

### 5.4 REA 的可用设计

REA 是一个通过 MCP 和 CLI 提供本地逆向工程能力的 Agent 工具链。它可以分析二进制、JavaScript、Electron、网站、Android、.NET、固件和运行时行为，并将结果以 Evidence 返回。

REA 最值得借鉴的是证据协议。

- 工具同时保留规范化结果和原始结果。
- 每份 Evidence 有稳定身份和来源信息。
- 结果携带 coverage、limitations、unknowns 和分析配置。
- 大结果可以被保留、摘要、分页和导出。
- Prompt 只在所需工具可用时提供相应工作流。
- CLI 和 MCP 使用相同的工作流与结果合约。
- 本地分析可以让代码和敏感资料留在客户环境中。

REA 的 MCP 合约明确区分观察结果、覆盖范围和未知项。结果未覆盖某个路径时，不能直接推断该路径不存在。

### 5.5 研究后的产品结论

产品保持通用定位是可行的。通用性需要通过稳定的核心对象、Evidence Contract、Connector API 和场景包实现。

软件开发和咨询可以使用同一条平台链路。

~~~text
目标
→ 问题
→ Evidence
→ Context Package
→ Issue
→ Agent Run
→ Review
→ Deliverable
~~~

软件开发使用代码、运行时、测试和 GitHub Connector。咨询使用录音、访谈、行业研究、客户确认和文档 Connector。

## 6. 场景包

### 6.1 场景包定义

场景包是基于通用核心的可安装方法集合，包含 Issue 类型、字段、状态、Skill、Connector、验证器、审批策略和交付模板。

场景包不改变平台核心对象。

### 6.2 软件开发场景包

适用于产品开发、维护、重构、逆向分析、测试和交付。

典型 Issue 类型包括：

- Feature Discovery
- Bug Investigation
- Reverse Engineering
- Architecture Decision
- Implementation
- Code Review
- QA Verification
- Release Delivery

典型 Connector 包括：

- GitHub、GitLab、Bitbucket
- REA
- CI/CD
- Issue Tracker
- Package Registry
- Runtime Logs
- Browser Automation
- Database

### 6.3 咨询场景包

适用于 AI 落地咨询、数字化转型、流程优化和服务产品设计。

典型 Issue 类型包括：

- Interview Analysis
- Current-State Mapping
- Industry Research
- Hypothesis Validation
- Problem Diagnosis
- Opportunity Assessment
- Solution Design
- Client Decision
- Roadmap Delivery

典型 Connector 包括：

- 录音转录
- 文档与知识库
- 行业搜索
- 表格和数据库
- 流程图与图表
- 飞书、钉钉、企业微信和 Slack
- 客户内部系统
- 报告和演示文稿生成器

### 6.4 其他场景包

平台可以继续支持：

- 产品研究
- 尽职调查
- 供应商评估
- 服务运营
- 组织变革
- 合规审查
- 技术选型
- 数据分析

## 7. 用户和使用任务

### 7.1 用户角色

#### 项目负责人

定义目标、范围、优先级、阶段、问题树、资源和审批门禁。

#### 专业执行者

完成研究、分析、设计、开发、测试或客户沟通。

#### Agent 管理者

配置 Agent、Skill、Connector、Runtime、预算和权限。

#### 审核者

审核证据、逻辑、代码、方案、风险和客户版本交付物。

#### 客户协作者

提供资料、确认事实、回答问题、审批方案和反馈实施结果。

#### 平台管理员

管理租户、身份、连接器、数据边界、审计、模型和部署。

### 7.2 用户任务

- 将自然语言目标转化为问题和候选 Issue。
- 将资料转化为可引用的 Evidence。
- 将 Evidence 组织为 Context Package。
- 让 Agent 使用指定工具执行工作。
- 让多个 Agent 围绕一个 Issue 进行分工和审核。
- 将审核后的结果传递给下游 Issue。
- 将执行结果转化为代码、报告、方案或客户变更。
- 查看每个结论的来源、限制、审批和版本。

## 8. 产品原则

### 8.1 通用核心与领域扩展分离

平台核心负责对象、权限、执行、证据和交付。场景包负责方法论和工具组合。

### 8.2 问题优先

Issue 服务于问题和目标。系统需要允许用户先建立问题，再生成执行 Issue。

### 8.3 Evidence 优先

关键结论需要关联原始资料、数据、代码位置、客户确认或其他可验证来源。

### 8.4 用户定义优先

Issue 类型、字段、状态、输出结构、验证规则和审批流程都支持用户创建、复制、继承、版本化和发布。

### 8.5 默认方法与自定义共存

平台提供可直接使用的模板和场景包。用户可以从空白类型开始，也可以在模板基础上修改。

### 8.6 Agent 可替换

Agent、模型、Skill、Connector 和 Runtime 独立建模，允许替换供应商和执行环境。

### 8.7 高风险动作需要审批

读取资料可以按照权限自动执行。发送客户内容、修改生产系统、合并代码、发布报告和触发外部变更需要按照策略进入审批。

### 8.8 未知项必须保留

系统需要保留未覆盖范围、矛盾证据、待确认问题和执行限制。未知不能自动转换为否定结论。

## 9. 信息架构

~~~text
Workspace
  ├─ Domain Packs
  ├─ Members and Roles
  ├─ Agents
  ├─ Skills
  ├─ Connectors
  ├─ Runtimes
  ├─ Workflows
  └─ Analytics

Engagement
  ├─ Objective and Constraints
  ├─ Stages
  ├─ Problems and Hypotheses
  ├─ Sources and Evidence
  ├─ Context Packages
  ├─ Issues
  ├─ Decisions and Gates
  ├─ Deliverables
  └─ Feedback and Retrospective
~~~

## 10. 核心对象模型

### 10.1 Workspace

工作区是组织、权限、连接器、Agent、Skill 和 Runtime 的管理边界。

### 10.2 Engagement

Engagement 表示一个需要持续解决问题并形成交付结果的项目。软件项目、咨询项目、研究课题和内部转型项目都可以使用 Engagement。

Engagement 包含目标、范围、约束、客户、参与者、资料边界、阶段和交付物。

### 10.3 Stage

Stage 表示流程位置，例如发现、研究、诊断、设计、实施、审核和交付。Stage 不决定 Issue 的工作方法。

### 10.4 Objective

Objective 表示项目要达到的结果。Objective 可以关联 Outcome、指标、约束和验收条件。

### 10.5 Problem

Problem 表示需要理解、验证、判断或解决的问题。Problem 可以关联多个 Hypothesis、Issue、Evidence、Decision 和 Deliverable。

### 10.6 Hypothesis

Hypothesis 表示待验证的解释、判断或假设。它需要记录支持证据、反对证据、证据缺口、验证方式、当前状态和负责人。

### 10.7 Issue

Issue 表示一个需要由人、Agent 或 Agent Team 执行的工作单元。Issue 保存目标、描述、上下文、状态、负责人、活动、运行记录、结构化输出和交付物。

Issue 可以属于某个 Problem，也可以独立存在。

### 10.8 Issue Type

Issue Type 定义工作方式。系统提供推荐模板，用户可以创建、复制、继承、修改和发布自定义类型。

Issue Type 不绑定具体行业。行业方法通过场景包提供默认类型。

### 10.9 Evidence

Evidence 是来自来源的可引用观察、计算、推断或未知项。Evidence 与 AI 生成的普通文本不同，它必须有来源和覆盖范围。

### 10.10 Context Package

Context Package 是给下游 Issue 使用的版本化上下文快照。它可以包含问题定义、事实、Evidence、Hypothesis、结论、矛盾、约束、未解决问题和推荐动作。

### 10.11 Decision

Decision 表示由成员、客户或审批者确认的判断。Decision 需要记录决策人、时间、输入 Evidence、备选方案、理由和后续动作。

### 10.12 Agent

Agent 表示可复用的工作身份和执行配置。Agent 包含角色、指令、Skill、Connector 权限、知识范围、模型、Runtime 选择、预算、输出格式和审批策略。

### 10.13 Skill

Skill 表示可复用的方法、参考资料、模板、脚本和验证规则。Skill 可以绑定多个 Agent，也可以由 Issue 类型默认引用。

### 10.14 Connector

Connector 表示外部系统或领域工具的能力适配器。Connector 可以通过 API、MCP、CLI、Webhook、文件系统或内网服务提供能力。

### 10.15 Runtime

Runtime 表示 Agent 实际执行的机器、容器、虚拟机、浏览器环境或客户内网节点。Runtime 是安全边界，不等同于 Agent。

### 10.16 Run

Run 表示一次具体执行。Run 记录触发来源、Agent、Runtime、输入上下文、消息、工具调用、输出、错误、审批、成本、时间和结果。

### 10.17 Workflow

Workflow 定义状态、交接、完成条件、拒绝回退、阻塞处理、审批和自动触发。

### 10.18 Gate

Gate 是需要人工或规则判断的阶段门禁。Gate 可以审核 Evidence、Context Package、代码、方案、客户版交付物或外部变更。

### 10.19 Deliverable

Deliverable 表示可交付结果，包括 Markdown、Docx、PDF、PPTX、代码、PR、数据表、路线图、系统配置和客户系统变更。

### 10.20 Domain Pack

Domain Pack 是场景包的发布单位，包含 Issue Type、Skill、Connector、Workflow、Validator 和 Deliverable Template。

## 11. Issue 类型系统

### 11.1 类型和阶段的关系

Stage 表示工作位于流程中的哪个位置。Issue Type 表示具体采用什么工作方式。

同一个 Issue Type 可以在多个 Stage 使用。同一个 Stage 也可以容纳多种 Issue Type。

### 11.2 IssueTypeDefinition

~~~text
IssueTypeDefinition
  id
  name
  description
  category
  icon
  version
  custom_fields
  input_schema
  output_schema
  completion_criteria
  validation_rules
  allowed_relations
  parent_child_rules
  default_workflow
  agent_policy
  connector_policy
  approval_policy
  permission_policy
  trigger_policy
~~~

### 11.3 自定义能力

用户可以定义：

- 文本、长文本、数字、日期、选择、评分和多人字段。
- 文件、链接、表格、JSON、引用和关系字段。
- 输入资料类型和上下文要求。
- 结构化输出格式。
- 完成条件和验证规则。
- 可用 Agent、Skill 和 Connector。
- 状态、交接、审批和失败策略。
- 父子 Issue、依赖、重复和影响关系。

### 11.4 类型版本

类型变更不会修改历史 Issue 的原始定义。新 Issue 使用新版本。迁移工具可以将旧 Issue 映射到新版本，并记录迁移差异。

## 12. Evidence Contract

### 12.1 设计目标

Evidence Contract 让不同领域的 Connector 使用统一的结果格式。REA 的软件分析、访谈转录、行业搜索、代码测试和数据库查询都可以提供 Evidence。

### 12.2 基础结构

~~~text
Evidence
  id
  source_ref
  source_type
  source_location
  captured_at
  produced_at
  content
  normalized_result
  raw_result_ref
  observation_type
  authority
  coverage
  limitations
  unknowns
  confidence
  digest
  parent_evidence_ids
  created_by
  reviewed_by
  status
~~~

### 12.3 Observation Type

默认支持：

- Observed，直接来自原始资料或工具观察。
- Calculated，基于数据或公式计算。
- Derived，基于多个观察整理得到。
- Inferred，基于证据进行的推断。
- Estimated，基于假设的估算。
- Hypothesis，尚待验证的假设。
- Unknown，当前资料或工具无法确定。

用户可以自定义名称，但不能删除“来源、覆盖范围、限制和未知项”这几个基础语义。

### 12.4 Coverage

Coverage 记录工具实际检查了什么、检查到什么程度、是否存在分页、是否存在未检查范围以及结果是否完整。

~~~text
Coverage
  status
  examined
  total
  next_cursor
  exhausted
  scope
~~~

### 12.5 Evidence 生命周期

~~~text
captured
→ normalized
→ reviewed
→ approved
→ superseded
→ archived
~~~

Evidence 被下游使用时保留版本。来源变化时，系统标记受影响的 Context Package、Issue 和 Deliverable。

### 12.6 大结果处理

平台不把完整代码库、长录音转录或大型数据集直接发送给 Agent。Connector 应返回摘要和可分页引用。完整结果保存在 Evidence Bundle 中，Agent 可以通过稳定引用读取指定页面。

### 12.7 证据冲突

当两个 Evidence 对同一主张产生冲突时，系统创建 Conflict Record，并要求用户或 Reviewer 处理。系统不自动以最新内容覆盖旧内容。

## 13. Context Package

### 13.1 结构

~~~text
ContextPackage
  id
  version
  source_issue_ids
  objective
  problem_definition
  observations
  evidence_refs
  hypotheses
  findings
  contradictions
  constraints
  unresolved_questions
  recommendations
  confidence
  freshness
  created_by
  reviewed_by
  status
  digest
  created_at
~~~

### 13.2 传递方式

下游 Issue 可以选择：

- 固定快照，保证运行可复现。
- 动态引用，自动获得最新版本提示。
- 经过筛选的 Evidence 子集。
- 只读摘要和指定页面。
- 由用户审批后的 Context Package。

### 13.3 上下文过期

当来源、Hypothesis、Decision 或 Evidence 变化时，系统计算影响范围，并将下游结果标记为：

- Current
- Review recommended
- Potentially stale
- Invalidated

## 14. Agent 系统

### 14.1 Agent 配置

Agent 包含：

- 名称和身份。
- 工作职责。
- 指令和边界。
- Skill。
- Connector 和工具权限。
- 可访问的 Workspace、Engagement、Issue 和 Evidence。
- 模型和服务商。
- Runtime 偏好。
- 并发限制。
- 时间、Token 和费用预算。
- 输出格式。
- 审批策略。
- 可触发的 Agent 或 Workflow。

### 14.2 Agent、Runtime 和 Run 的关系

| 对象 | 责任 |
| --- | --- |
| Agent | 决定谁工作、如何工作和可以使用什么 |
| Runtime | 决定在哪里运行、使用哪些系统权限和执行能力 |
| Run | 记录一次实际执行和结果 |

### 14.3 单 Agent 模式

适用于摘要、分类、资料提取、单一研究、代码修改、测试、报告初稿和结构化转换。

### 14.4 多 Agent 模式

适用于可拆分的复杂研究、方案论证、跨领域分析、代码实现与审核。

默认采用 Leader 路由。Leader 先读取 Issue 和 Context Package，再决定是否调用 Specialist、Reviewer 或其他成员。

### 14.5 Squad

Squad 由 Leader、Specialist 和可选 Reviewer 组成。Squad 必须定义：

- 角色和职责。
- 共享上下文。
- 私有上下文。
- 工具权限。
- 最大协作轮数。
- 最大运行时间。
- 最大预算。
- 交接条件。
- 失败和回退策略。
- 人工介入条件。
- 防循环规则。

成员加入 Squad 不会自动产生 Run。只有 Leader 显式交接后才创建成员 Run。

### 14.6 Run 生命周期

~~~text
deferred
→ queued
→ dispatched
→ running
→ awaiting_approval
→ completed

running
  ├→ failed
  ├→ cancelled
  ├→ blocked
  └→ superseded
~~~

Run 必须支持幂等键、取消、超时、重试、部分结果保存、人工接管和恢复。

### 14.7 Agent 自主创建 Issue

Agent 可以提出新 Issue，但默认需要人工确认。以下情况可以配置为自动创建：

- 由固定 Workflow 产生的下游 Issue。
- 由已批准的 Issue Type 生成的子 Issue。
- 由确定性规则触发的补充任务。

系统必须限制自动创建数量、层级、循环和预算。

## 15. Skill 系统

### 15.1 Skill 结构

~~~text
Skill
  id
  name
  purpose
  instructions
  reference_files
  templates
  scripts
  required_connectors
  input_schema
  output_schema
  validation_rules
  version
  source
  reviewed_at
~~~

### 15.2 Skill 来源

- 用户手动创建。
- 从项目方法沉淀。
- 从本地目录导入。
- 从 GitHub URL 导入。
- 从场景包安装。
- 从 Agent Run 中提炼。

第三方 Skill 在进入 Runtime 前需要显示来源、权限、文件和潜在工具调用。Skill 不能通过文本指令绕过工具权限。

## 16. Connector 系统

### 16.1 Connector 类型

- API Connector
- MCP Connector
- CLI Connector
- File Connector
- Webhook Connector
- Database Connector
- Browser Connector
- Internal Network Connector

### 16.2 Connector 合约

每个 Connector 必须声明：

- 能力名称。
- 输入 Schema。
- 输出 Schema。
- 读取和写入属性。
- 所需凭证。
- 数据位置。
- 运行环境要求。
- 可见范围。
- 是否产生 Evidence。
- 是否支持取消和分页。
- 错误和重试行为。
- 是否需要人工审批。

### 16.3 REA Connector

REA Connector 作为软件开发场景包的首个深度 Connector。

~~~text
Issue
→ REA MCP Session
→ Static or Runtime Analysis
→ Evidence Bundle
→ Feature Trace or Comparison
→ Context Package
→ Implementation Issue
→ GitHub PR
→ Verification Evidence
~~~

REA Connector 需要保存：

- REA 版本和分析配置。
- Provider 类型和版本。
- 目标文件或目录的 Digest。
- Evidence ID 和 Bundle 引用。
- Coverage、Limitations 和 Unknowns。
- 分析结果和后续验证结果。

REA Connector 的本地工具依赖由 Runtime 管理。Hopper、IDA、Ghidra 等第三方工具的许可和使用限制需要单独展示。

### 16.4 GitHub Connector

GitHub Connector 支持：

- 仓库和分支读取。
- Issue 与代码目录关联。
- 分支创建。
- Commit 和 PR 创建。
- CI 运行和测试结果读取。
- PR 审核状态回写。
- 合并和部署结果回写。

高风险写入动作按照 Workflow 和审批策略执行。

## 17. 工作流系统

### 17.1 状态模型

平台提供推荐状态，用户可以添加和修改自定义状态。

~~~text
backlog
→ todo
→ in_progress
→ in_review
→ awaiting_client
→ approved
→ done

任意执行状态可以进入 blocked、failed、cancelled 或 superseded
~~~

状态需要绑定生命周期类别，但状态名称和交接规则可配置。

### 17.2 交接

状态进入时可以：

- 指定成员。
- 指定 Agent。
- 指定 Squad。
- 生成新的 Run。
- 传递 Context Package。
- 要求人工审批。
- 生成下游 Issue。

### 17.3 完成条件

Issue 的完成条件由 Issue Type 定义，可以包括：

- 必填输出字段完整。
- 每个关键结论都有 Evidence。
- Reviewer 通过。
- 测试达到指定结果。
- 客户完成确认。
- Deliverable 发布完成。
- 外部系统变更成功。

## 18. 核心业务流程

### 18.1 通用问题解决流程

~~~text
创建 Engagement
→ 定义 Objective 和 Constraints
→ 收集 Sources
→ 生成 Evidence
→ 建立 Problems 和 Hypotheses
→ 创建或生成 Issues
→ 分配 Agent、成员或 Squad
→ 执行 Run
→ Review 和 Gate
→ 形成 Decision
→ 生成 Deliverable
→ 接收 Feedback
→ 更新问题和知识
~~~

### 18.2 软件开发流程

~~~text
Feature 或 Bug Issue
→ 代码和运行时调查
→ REA Evidence
→ Architecture 或 Implementation Issue
→ Builder Agent
→ Reviewer Agent
→ QA Agent
→ GitHub PR
→ CI Verification
→ 发布或回滚
~~~

### 18.3 咨询流程

~~~text
资料和访谈导入
→ 访谈分析 Issue
→ Evidence 审核
→ Current-State Mapping
→ Problem Diagnosis
→ Hypothesis Validation
→ Solution Design
→ Client Decision
→ Roadmap Delivery
→ 实施反馈
~~~

## 19. 产品功能需求

### 19.1 Workspace 和 Engagement

#### P0

- 创建 Workspace 和 Engagement。
- 配置目标、范围、约束、客户和参与者。
- 创建 Stage 和顺序。
- 配置项目权限和资料边界。
- 安装场景包。
- 查看项目活动和审计记录。

#### P1

- 项目模板。
- 客户门户。
- 目标和结果指标。
- 项目健康度。
- 跨项目知识复用。

### 19.2 Issue

#### P0

- 创建、编辑、关闭、归档 Issue。
- 创建、复制和修改 Issue Type。
- 自定义字段、状态、输入和输出 Schema。
- 父子 Issue、依赖、重复和关系。
- 绑定 Problem、Hypothesis、Evidence 和 Context Package。
- 指派成员、Agent 或 Squad。
- 记录所有 Run、评论、状态变化和交付物。
- 支持 Backlog、Blocked、Review 和 Awaiting Client。
- 支持完成条件和人工审批。

#### P1

- Issue 图谱。
- 问题树。
- Evidence 到结论的追踪。
- 影响分析。
- 批量生成下游 Issue。
- 类型版本迁移。

### 19.3 Evidence 和 Context

#### P0

- 文件上传和解析。
- 文本、表格和链接引用。
- Evidence 标准结构。
- 原始结果和规范化结果保存。
- 来源位置和时间戳。
- Coverage、Limitations 和 Unknowns。
- Context Package 创建和版本化。
- 上下游引用。
- 人工审核和批准。
- 过期标记。

#### P1

- 录音转录和说话人识别。
- 外部知识库连接。
- 自动矛盾检测。
- Evidence 影响分析。
- Evidence Bundle 导出和导入。
- REA Connector。

### 19.4 Agent 和 Run

#### P0

- 创建 Agent。
- 配置角色、指令、Skill、工具和权限。
- 配置模型、Runtime、预算和输出格式。
- 单 Agent Run。
- Run 队列、取消、暂停、失败、重试和超时。
- Run 日志和工具调用记录。
- 人工审批。
- 成本和时长统计。

#### P1

- Agent Team 和 Squad。
- Leader 路由。
- 成员交接。
- 多 Agent 并行。
- Agent 版本。
- Agent 评估集。
- Runtime 容量和健康度。
- Inbox 和人工待处理事项。

### 19.5 Skill

#### P0

- 创建、编辑和版本化 Skill。
- 绑定 Agent 和 Issue Type。
- 配置参考资料、模板和脚本。
- 声明输入输出和验证规则。

#### P1

- 从 GitHub 或本地目录导入。
- 从 Run 中提炼 Skill。
- Skill 评估和复用统计。
- 场景包中的 Skill 管理。

### 19.6 Connector

#### P0

- MCP Connector 注册。
- API Connector 注册。
- Connector 权限和凭证管理。
- 读取、写入和审批属性。
- Connector 健康检查。
- 失败、重试和幂等。

#### P1

- REA。
- GitHub。
- 录音转录。
- 企业知识库。
- 飞书、钉钉和企业微信。
- 客户内网 Connector。

### 19.7 Workflow 和 Gate

#### P0

- 自定义状态。
- 状态交接。
- Agent、成员和 Squad 路由。
- 完成条件。
- 审批节点。
- 拒绝回退。
- Blocked 和失败处理。
- 重试和取消策略。

#### P1

- 条件分支。
- 循环和回退。
- 阶段门禁。
- 自动生成下游 Issue。
- Workflow 模板和版本迁移。

### 19.8 Deliverable

#### P0

- Markdown 生成。
- 文件和版本管理。
- Evidence 和 Context Package 引用。
- 内部版和客户版。
- 审核和发布状态。
- 从 Deliverable 回到 Issue、Run、Evidence 和 Decision。

#### P1

- Docx、PDF 和 PPTX。
- GitHub PR 和 Commit 关联。
- 客户门户发布。
- 版本差异比较。
- 交付结果反馈。

## 20. Plane 适配器历史方案

本节保留早期的外部集成设计，便于追踪调研和代码来源。它不属于当前 MVP、默认用户路径或核心验收。Daily 的本地对象、Agent Runtime、Evidence、Context Package 和 Deliverable 不依赖 Plane。未来若重新启用本节方案，需要单独完成产品、许可证、安全、数据映射和验收评审。

### 20.1 Daily 的职责

Daily 负责：

- Workspace、Project 和 Stage。
- Issue、状态、评论和基础活动。
- 人员、Agent 和项目权限。
- Issue 关系、资料和附件。
- 本地运行、Evidence、Context Package 和交付血缘。

Plane 连接器曾被设想为将这些对象与外部 Work Item 建立可选映射。该映射目前不属于 Daily 的主线实现。

### 20.2 领域服务的职责

Daily 本地领域模型负责：

- Objective、Problem、Hypothesis 和 Decision。
- Evidence 和 Evidence Bundle。
- Context Package。
- Agent、Skill、Connector、Runtime 和 Run。
- Deliverable Lineage。
- 评估、成本、审计和影响分析。

### 20.3 同步规则

以下规则只描述未来适配器的历史设计，当前 MVP 不实现它们。

- Daily Issue 是工作项的主记录。
- 外部 Work Item 只在未来单独启用适配器后作为映射对象。
- Daily 保存 Issue 的扩展对象和执行关系。
- Plane Webhook 通过 event_id 幂等处理。
- webhook delivery_id 用于投递级别诊断。
- 状态同步由事件驱动，定期任务负责补偿。
- 领域服务写回 Plane 时记录来源和幂等键。
- Plane API 版本和 OpenAPI Schema 需要被持续检测。

### 20.4 断连和恢复

外部适配器或 Runtime 暂时不可用时：

- 新 Run 进入 queued 或 deferred。
- 领域服务继续保存本地 Evidence 和运行日志。
- 恢复后按事件顺序补偿同步。
- 重复事件不创建重复 Issue、Run 或 Deliverable。

### 20.5 Plane Desktop 审计结论

现有 Plane Desktop 3.0.1 是 Electron + ToDesktop 的桌面外壳，主要通过 WebContentsView 承载远程或自托管 Plane Web 应用。本地代码负责实例连接、标签页、网关、更新和深链，业务对象仍然位于 Plane 服务端。这些观察只用于桌面外壳研究，不改变 Daily 的独立产品边界。

本产品可以复用其桌面外壳思路和实例连接方式。领域对象、Agent Orchestrator、Evidence 和本地 Runtime 需要由本产品控制。

现有报告显示远程实例页面可以调用部分桌面桥接能力，部分应用级 IPC Handler 也缺少明确的 sender allowlist。新客户端需要将实例切换、外部导航、文件访问和高风险动作放在主进程控制，并对每个 IPC 请求校验来源和授权范围。

## 21. 技术架构

~~~text
                    Web / Desktop / Chat / API
                              │
                    Workbench Application
                              │
        ┌─────────────────────┴─────────────────────┐
        │                                           │
   Daily Domain Model                         Optional Connectors
   Workspace / Issue / Stage                   GitHub / IM / user-defined
   Problem / Evidence / Run                    Import / external actions
   Context / Decision / Deliverable             API / CLI / MCP
        │                                           │
        └─────────────────────┬─────────────────────┘
                              │
                    Agent Orchestrator
          Queue / Run / Squad / Workflow / Budget
                              │
                    Connector Gateway
       MCP / API / CLI / File / Browser / Database
                              │
                    Runtime Control Plane
       Cloud / Local / Container / VM / Customer VPC
                              │
                GitHub / REA / Search / Knowledge Base
~~~

### 21.1 Orchestrator 要求

- Run 状态持久化。
- 幂等和重复执行保护。
- 超时、取消、重试和补偿。
- 并发、预算和 Token 限制。
- 人工审批暂停和恢复。
- 事件流和审计。
- 子 Run 和父 Run 关系。
- 运行结果与 Evidence 绑定。

### 21.2 Runtime 要求

- 专用执行用户。
- 项目级文件挂载。
- 凭证隔离。
- 网络出口策略。
- 工具白名单。
- 容器、虚拟机或客户内网节点。
- 运行环境健康检查。
- 资源、日志和进程回收。

### 21.3 桌面客户端信任边界

桌面客户端采用主进程、渲染进程和本地 Runtime 分层。

| 层级 | 能力 | 约束 |
| --- | --- | --- |
| Renderer | 展示项目、Issue、Evidence、Run 和交付物 | 不直接访问文件系统、凭证或任意网络 |
| Main Process | 实例连接、窗口、IPC、文件授权和进程监督 | 校验 sender、导航目标、路径和动作权限 |
| Local Runtime | REA、MCP、Git、测试和本地 Agent | 使用项目目录白名单、工具白名单和凭证隔离 |
| Remote Runtime | 客户内网或云端执行 | 通过签名任务、短期凭证和审计回传结果 |

实例切换和外部导航必须使用域名白名单或用户明确确认。IPC 消息需要包含请求来源、目标对象、授权范围和幂等键。

### 21.4 事件和可恢复性

核心事件至少包括：

~~~text
run.queued
run.dispatched
run.started
run.awaiting_approval
run.completed
run.failed
run.cancelled
evidence.created
evidence.approved
evidence.superseded
github.branch.created
github.pr.created
github.ci.completed
github.pr.merged
~~~

Run 需要保存 input_context_digest、agent_id、runtime_id、connector_call_ids、output_evidence_ids、idempotency_key 和 parent_run_id。外部 Connector 的幂等键用于去重。断连时事件进入本地持久化队列，恢复后进行补偿调用。

## 22. 权限、安全和合规

### 22.1 权限层级

- Workspace。
- Engagement。
- Stage。
- Issue。
- Evidence。
- Connector。
- Runtime。
- Deliverable。

### 22.2 Agent 权限

每个 Agent 需要单独配置：

- 可读资料。
- 可写对象。
- 可调用 Connector。
- 可执行动作。
- 可触发的 Agent。
- 是否允许访问客户系统。
- 是否需要审批。

### 22.3 数据治理

- 租户隔离。
- 客户和项目隔离。
- PII 识别和脱敏。
- 数据保留和删除。
- 模型供应商数据策略。
- 加密和密钥轮换。
- 访问和导出审计。
- 本地、私有化和内网部署。
- 外部请求和出口日志。

### 22.4 高风险动作

以下动作默认需要审批：

- 修改生产系统。
- 合并或发布代码。
- 向客户发送材料。
- 修改客户数据。
- 使用未授权的外部 Connector。
- 导出敏感 Evidence。
- 创建大量下游 Issue。

## 23. MVP 设计

### 23.1 MVP 目标

验证通用核心能否同时支持软件开发和咨询两个场景，并形成可追踪的“Evidence 到交付物”闭环。

### 23.2 MVP 核心能力

- Electron 桌面客户端外壳。
- 单窗口三栏工作台。
- 本地项目目录和 Runtime 连接。
- Workspace 和 Engagement。
- Stage。
- 用户自定义 Issue Type。
- 自定义字段、状态、输入和输出 Schema。
- Problem、Hypothesis 和 Decision 基础对象。
- 文件上传和文本解析。
- Evidence Contract。
- Context Package。
- 单 Agent Run。
- Leader、Specialist、Reviewer 三角色基础 Squad。
- Run、审批、失败、取消和重试。
- MCP Connector Gateway。
- Local Files、REA、GitHub 和用户自定义 Connector。
- Markdown Deliverable。
- Evidence、Run 和 Deliverable 审计。

### 23.2.1 MVP 桌面界面

- Project Overview。
- Issue Workspace。
- Evidence Viewer。
- Agent Run Drawer。
- Deliverable Preview。
- 可展开的 Run Console。

### 23.2.2 MVP 垂直切片验收

- 新用户可以在 10 分钟内完成 Issue 创建、Agent Run 启动、Evidence 查看和结果审核。
- 软件开发流程可以产出 PR 和测试结果。
- 咨询流程可以产出带引用的 Markdown。
- 每个关键结果都可以回到来源。
- 运行状态、审批、失败和重试都可以在客户端内看到。

### 23.3 MVP 场景验证

#### 软件开发验证

~~~text
Reverse Engineering Issue
→ REA Connector
→ Evidence Bundle
→ Implementation Issue
→ GitHub Connector
→ PR 和测试结果
~~~

#### 咨询验证

~~~text
Interview Analysis Issue
→ 访谈资料和引用 Evidence
→ Problem Diagnosis Issue
→ Solution Design Issue
→ 带引用的 Markdown 方案
~~~

两个流程共用 Issue、Evidence、Context Package、Agent Run、Review 和 Deliverable。

### 23.4 MVP 暂缓能力

- 完整 PPTX 自动设计。
- 大规模客户门户。
- 复杂条件循环。
- 自动创建无限层级 Issue。
- 全量企业 IM 连接。
- 复杂图谱和知识图谱推理。
- 多模型自动竞价。
- 全自动生产环境变更。

## 24. 版本路线图

具体实现任务、状态和优先级以 [`docs/issue-roadmap.md`](docs/issue-roadmap.md) 为准。本节描述产品阶段，不替代实现 Issue 清单。

### 当前代码状态

- 已完成 Electron 桌面外壳、本地 Workspace、Project、Stage、Issue Type、Issue Store、Run Store、Evidence Store 和 Context Package Store。
- 已完成单 Agent Coordinator、Local Files Connector、动态 Evidence Viewer 和基础 Run Console。
- 已完成 Agent Registry、可恢复 Squad Run、Context 冲突审核、Solution Issue 和 Markdown Deliverable 导出。
- 已提供 REA CLI Transport、GitHub 只读研究入口和桌面端研究桥接。Plane Adapter 和 Plane Reuse 保留为隔离的参考与兼容代码，不属于核心进度。
- REA、MCP、GitHub 的真实生产凭据和更完整写入能力仍按连接器路线推进。

### V0.2 研究与验证版

- 完成通用对象模型。
- 完成 Evidence Contract。
- 完成 Daily 本地领域存储和 Issue 工作区。
- 完成 MCP Connector Gateway。
- 完成 REA 技术验证。
- 完成软件和咨询两个演示流程。

### V0.3 核心闭环版

- 自定义 Issue Type。
- Context Package。
- 单 Agent Run。
- 基础审批。
- Markdown Deliverable。
- GitHub 和 REA Connector。

### V0.4 多智能体版

- Squad Leader 路由。
- Specialist 和 Reviewer 交接。
- 预算、并发和循环控制。
- Agent 评估集。
- Inbox 和人工待处理事项。

### V0.5 场景扩展版

- 咨询场景包。
- 访谈转录。
- 行业研究。
- 飞书、钉钉和企业微信。
- Docx、PDF 和 PPTX。
- 客户门户。

## 25. 验收标准

### 25.1 通用核心

- 用户可以创建一个 Engagement 和多个 Stage。
- 用户可以创建自定义 Issue Type。
- 用户可以为类型定义字段、输入、输出和完成条件。
- 用户可以创建 Problem、Hypothesis 和 Decision。
- 用户可以将 Issue 关联到 Problem 和 Context Package。

### 25.2 Evidence

- Connector 可以返回统一 Evidence。
- Evidence 包含来源、位置、时间、类型、覆盖范围和限制。
- Evidence 可以关联原始结果和规范化结果。
- 大结果可以保存、摘要、分页和导出。
- Evidence 经过审核后可以进入 Context Package。
- 上游变更会标记下游内容可能过期。

### 25.3 Agent 和 Run

- 一个 Issue 可以启动单 Agent Run。
- 一个 Issue 可以启动 Agent Team。
- Agent、Runtime 和 Run 独立显示。
- Run 支持排队、运行、暂停、取消、失败、重试和完成。
- 多智能体协作有预算、轮数、超时和防循环限制。
- 每次工具调用和审批都有审计记录。

### 25.4 REA Connector

- 用户可以通过 MCP 配置 REA。
- REA 分析结果可以保存为 Evidence Bundle。
- Evidence 包含 REA 版本、目标摘要、Provider、Coverage、Limitations 和 Unknowns。
- 分析结果可以传递给下游 Implementation Issue。
- REA 运行失败、超时和大结果可以恢复或分页读取。

### 25.5 咨询流程

- 用户可以上传访谈文本和项目资料。
- 访谈分析 Issue 可以输出带引用的事实、观点和待确认问题。
- 诊断 Issue 可以读取已审核 Context Package。
- 方案 Issue 可以读取诊断结果并输出 Markdown 方案。
- 方案中的关键结论可以回溯到 Evidence 和 Decision。

### 25.6 外部适配器（未来评审）

当前 MVP 不要求 Plane 连接、导入、同步或回写。未来若接入任意外部工作项系统，必须单独定义对象映射、幂等、断连恢复、冲突记录和数据权限，并通过独立验收。

## 26. 指标

### 26.1 用户价值

- 从目标到结构化问题的时间。
- 从资料导入到初步结果的时间。
- 单个项目的人工投入。
- 交付周期。
- 方案返工率。
- 客户确认时间。
- 历史方法和 Evidence 的复用率。

### 26.2 结果质量

- 关键结论 Evidence 覆盖率。
- Reviewer 通过率。
- 客户版交付物通过率。
- 事实、推断和假设的正确分类率。
- Unknown 被正确保留的比例。
- 过期 Context 被发现的比例。
- 软件实现测试通过率。

### 26.3 Agent 运营

- Run 成功率。
- 工具失败率。
- 平均成本。
- 平均时长。
- 人工审批等待时间。
- 多 Agent 循环率。
- 重试率。
- Agent 结果被人工采纳的比例。

## 27. 风险和应对

### 27.1 通用性导致配置复杂

提供默认场景包、模板和向导。高级自定义能力逐步开放。

### 27.2 Issue 数量膨胀

问题、Decision、Evidence 和 Deliverable 不强制转换为 Issue。Agent 创建下游 Issue 默认需要确认，并限制数量和层级。

### 27.3 Agent 生成不可靠结论

使用 Evidence Contract、Coverage、Limitations、Unknowns、结构化输出和人工 Gate。使用场景评估集衡量真实结果。

### 27.4 多智能体成本失控

默认单 Agent。多 Agent 需要配置角色、预算、轮数、超时和停止条件。

### 27.5 上下文污染和过期

使用项目级权限、固定快照、动态引用、Digest 和影响分析。

### 27.6 外部适配器一致性

未来接入外部工作项系统时，需要使用幂等键、补偿任务、状态映射、版本兼容检测和冲突记录。该风险不属于当前核心闭环。

### 27.7 Runtime 权限过大

使用专用执行用户、容器、虚拟机、客户内网节点和工具白名单。高风险写入进入审批。

### 27.8 连接器安全风险

Connector 必须声明读写属性、凭证主体、数据位置和审批要求。MCP 工具不能仅通过名称判断为安全读取操作。

### 27.9 许可证和商业化

Plane 的开源版本使用 AGPL-3.0。Multica 使用带附加条件的 source-available 许可。REA 作者代码采用 MIT，但第三方内容和商业分析工具仍受各自许可约束。商业化前需要逐项核对代码、运行时、插件、依赖和托管方式。

### 27.10 客户责任和合规

系统必须保留来源、审核人、决策人、版本和外部变更记录。产品不应把 Agent 输出直接标记为客户承诺或事实结论。

## 28. 待决策事项

1. 产品品牌和正式名称。
2. Daily 已确定为独立产品。Plane 仅作为参考和未来单独评审的隔离兼容层。
3. 首个默认场景包是软件开发、咨询，还是两者同时发布。
4. REA Connector 是否作为软件场景包的默认能力。
5. 领域服务是否独立部署，还是先作为 Daily 的本地或客户内网 Runtime 运行。
6. 首版支持哪些模型供应商和本地模型。
7. 是否需要首版支持客户内网 Runtime。
8. 客户是否直接进入系统，还是先服务内部团队。
9. Deliverable 首版只支持 Markdown，还是同时支持 PDF 和 Docx。
10. Agent 自动创建下游 Issue 的默认审批级别。
11. Evidence 等级是否允许项目级自定义。
12. 场景包是否允许第三方发布和安装。

## 29. 推荐实施顺序

~~~text
第一步
通用对象模型与 Evidence Contract

第二步
本地 Runtime、MCP Connector Gateway 和 Run Orchestrator

第三步
REA 软件分析 Connector 和 GitHub Connector

第四步
访谈资料 Connector 和咨询场景包

第五步
Squad、Reviewer、复杂 Workflow 和客户门户
~~~

第一阶段的核心验证不在于 Agent 数量，而在于同一套对象和证据协议能否同时支持以下两个闭环。

~~~text
软件开发
逆向分析 → Evidence → 实现 → PR → 验证

咨询交付
访谈分析 → Evidence → 诊断 → 方案 → 交付
~~~

## 30. 参考资料

- [Plane Developer Documentation](https://developers.plane.so/)
- [Plane API v2](https://developers.plane.so/api-reference/v2/introduction)
- [Plane Webhooks](https://developers.plane.so/dev-tools/intro-webhooks)
- [Plane Self-hosted](https://plane.so/self-hosted)
- [Multica Documentation](https://multica.ai/docs)
- [Multica Issues](https://multica.ai/docs/issues)
- [Multica Agents](https://multica.ai/docs/agents)
- [Multica Squads](https://multica.ai/docs/squads)
- [Multica Workflows](https://multica.ai/docs/workflows)
- [Multica Skills](https://multica.ai/docs/skills)
- [Multica Runs](https://multica.ai/docs/tasks)
- [OpenBot How It Works](https://github.com/CopilotKit/OpenBot/blob/main/docs/how-openbot-works.md)
- [OpenBot Architecture](https://github.com/CopilotKit/OpenBot/blob/main/docs/architecture.md)
- [REA README](https://github.com/morluto/rea/blob/main/README.md)
- [REA MCP Runtime Contracts](https://github.com/morluto/rea/blob/main/docs/reference/mcp-contracts.md)
- [REA CLI and Evidence](https://github.com/morluto/rea/blob/main/docs/getting-started/cli.md)
- [REA Guided MCP Prompts](https://github.com/morluto/rea/blob/main/docs/getting-started/mcp-prompts.md)
- [REA License](https://github.com/morluto/rea/blob/main/LICENSE)


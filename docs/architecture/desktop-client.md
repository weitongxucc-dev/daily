# Daily 桌面客户端架构

## 产品边界

桌面客户端是 Daily 的主要产品形态。Daily 自己拥有 Workspace、Issue、Agent Run、Evidence、Context Package、Decision 和交付血缘。Plane 和 Multica 只提供产品设计参考，Daily 的核心运行不依赖它们。

Daily 的核心链路如下。没有 Plane 服务、地址、账号或 API Key 时，这条链路仍必须可以完成。

```text
授权材料 → 参谋追问与补证 → FDE 确认 Problem 与验收条件
→ 选择方案 → 委派 Issue → Run / Evidence → 现场验证 → 消项或迭代
```

Plane 适配代码属于隔离的未来兼容层，不进入默认用户路径，也不能定义 Daily 的领域对象、启动条件或验收标准。

## 进程边界

```text
Renderer
  UI, navigation, Issue, Evidence and Deliverable views

Main process
  IPC, navigation allowlist, path authorization, sync and process supervision

Local runtime
  REA, MCP, Git, tests and local Agent execution

Supabase control plane and independent hosted runtime
  Auth, authoritative domain data, cross-device approvals, cloud runs

Core connectors
  Local Files, REA, GitHub, MCP and user-defined connectors

Isolated future integrations
  Plane adapter, domain service and customer Runtime
```

Renderer 不访问凭据、任意路径或子进程。Main Process 在转发请求前校验发送方、目标、已授权项目路径和动作权限。

## 第一条纵向闭环

```text
同一 Engagement 中确认的 Problem → 已审核 Context → Solution Space
→ 开发 Issue 指派 Agent → 本地或云端 Run → PR 与测试 → 原 Problem 的业务验收
```

## V0 用户界面

- Engagement 首页、Problem 详情与解决方案子空间
- Issue Workspace
- Evidence Viewer
- Agent Run Drawer
- Deliverable Preview
- Expandable Run Console

主窗口采用三栏布局。左栏负责工作区导航，中栏展示当前对象，右侧抽屉展示上下文、分配关系、审批和 Run 状态。底部控制台在软件场景显示 Terminal、REA、Git 和测试输出，在咨询场景显示转录和引用输出。

## 实现规则

- Define object and event schemas before real integrations.
- Use idempotency keys for Run creation and webhook handling.
- Store Evidence with source references, digests, coverage, limitations and unknowns.
- Persist local events while connectors or a Runtime are unavailable.
- Keep third-party provider adapters outside the domain model.
- Add real credentials only after mock flows and state transitions are tested.

### 本机审查工具

在 Electron 桌面打开 Connector Gateway，在「MCP 审查工具」填写显示名称、Streamable HTTP 地址、工具名与固定 JSON 参数。保存时核对远端只读工具目录，然后在 Agent 设置里分配该连接器。DailyRuntimeService 从本机配置恢复 Registry，使用已分配的 MCP 工具执行 Run，并将返回文本写成可追溯的 Evidence。停用配置会从运行时注销连接器；已经绑定的 Agent 再次运行时会提示工具已停用。

便携工作台在工单邀审时按次授权，可在「协助审查」核对回执。两个桌面入口复用同一套 Registry 适配器和 HTTP 传输，各自保存本机配置。当前支持无认证的只读工具，由用户指定工具与参数。

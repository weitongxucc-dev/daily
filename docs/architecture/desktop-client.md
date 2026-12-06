# Daily 桌面客户端架构

## 产品边界

桌面客户端是 Daily 的主要产品形态。Daily 自己拥有本地 Workspace、Issue、Agent Run、Evidence、Context Package、Decision 和交付血缘。Plane 和 Multica 只提供产品设计参考，Daily 的核心运行不依赖它们。

Daily 的核心链路如下。没有 Plane 服务、地址、账号或 API Key 时，这条链路仍必须可以完成。

```text
Daily Issue → Agent Run / Squad → Connector → Evidence
→ Context Package → Solution Issue / Deliverable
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

Core connectors
  Local Files, REA, GitHub, MCP and user-defined connectors

Isolated future integrations
  Plane adapter, domain service and customer Runtime
```

Renderer 不访问凭据、任意路径或子进程。Main Process 在转发请求前校验发送方、目标、已授权项目路径和动作权限。

## 第一条纵向闭环

```text
Daily Issue
→ Agent Run / Squad
→ MCP / REA Evidence
→ Context Package
→ Solution Issue / Deliverable
→ GitHub branch and PR
→ CI / Test Verification
```

## V0 用户界面

- Project Overview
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

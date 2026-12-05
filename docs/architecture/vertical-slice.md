# Daily 第一条纵向闭环

## 目标

验证 Daily 的核心价值，不依赖完整多智能体系统即可完成一次可追踪的问题解决任务。

```text
Daily Issue
→ Run
→ Connector
→ Evidence
→ Context Package
→ 下游 Work Item
```

## 当前已落地

- `JsonFileIssueStore` 在本地保存 Daily Issue，桌面客户端不需要 Plane 服务即可启动和运行。
- `JsonFileWorkspaceStore` 保存 Workspace、Project、Stage 和 Issue Type，并支持从桌面端创建 Issue 和自定义 Issue Type。
- `PlaneHttpClient` 使用 Plane API v2 作为可选连接器，读取、创建和更新外部 Work Item。
- Plane API 错误统一转换为 `PlaneApiError`，对限流和服务端错误执行有限重试。
- `JsonFileRunStore` 将 Run 和事件写入版本化 JSON 快照，支持客户端重启后恢复。
- `SingleAgentRunCoordinator` 负责 Run、ConnectorCall 和 Evidence 的最小血缘链路。
- `LocalFilesConnector` 可以读取授权本地工作区中的文本文件，并生成带来源、覆盖范围、限制和未知项的 Evidence。
- `JsonFileAgentStore` 保存 Agent Registry，Issue 创建时可以选择已注册 Agent。
- Context Package 支持审核状态更新，审核后的上下文可以生成并持久化 Markdown Deliverable，桌面端可直接预览最近交付物。
- REA Connector 的 Mock transport 已可验证单 Agent 运行结果，真实 REA Transport 尚未接入。

## 下一步接线

1. 接入真实 REA MCP / CLI Transport。
2. 增加多 Agent 协作编排、Run 历史详情和 Evidence 审核。
3. 将 Plane 连接器放入可选集成设置，补齐映射、Webhook 和冲突补偿。
4. 启用 Plane 同步时，创建下游外部 Work Item，并写入来源 Issue、Evidence 和 Context Package 摘要。

## 验收

同一个 Run 在客户端重启后仍可查询。一次 REA 分析需要同时产生 Run 完成记录、ConnectorCall 记录和带来源的 Evidence。启用 Plane 连接器后，重复的外部事件不能重复创建 Daily Issue 或 Run。

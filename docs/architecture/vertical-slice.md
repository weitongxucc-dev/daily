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
- `PlaneHttpClient` 使用 Plane API v2 作为可选连接器，读取、创建和更新外部 Work Item。
- Plane API 错误统一转换为 `PlaneApiError`，对限流和服务端错误执行有限重试。
- `JsonFileRunStore` 将 Run 和事件写入版本化 JSON 快照，支持客户端重启后恢复。
- `SingleAgentRunCoordinator` 负责 Run、ConnectorCall 和 Evidence 的最小血缘链路。
- REA Connector 的 Mock transport 已可验证单 Agent 运行结果。

## 下一步接线

1. 在 Electron Main Process 创建本地 Runtime Facade。
2. 将真实 REA 进程注册为 Connector transport。
3. 将 Evidence Bundle 和 Context Package 保存到本地领域存储。
4. 支持自定义 Issue 类型、阶段和 Agent 分配。
5. 将 Plane 连接器放入可选集成设置，不影响 Daily 本地运行。
6. 启用 Plane 同步时，创建下游外部 Work Item，并写入来源 Issue、Evidence 和 Context Package 摘要。

## 验收

同一个 Run 在客户端重启后仍可查询。一次 REA 分析需要同时产生 Run 完成记录、ConnectorCall 记录和带来源的 Evidence。启用 Plane 连接器后，重复的外部事件不能重复创建 Daily Issue 或 Run。

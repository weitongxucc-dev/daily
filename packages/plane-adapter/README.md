# Plane Adapter

Plane Adapter 是 Daily 的隔离兼容层，将 Plane API v2 和 v2 Webhook 事件映射到外部工作项。Daily 的本地 Issue、Run、Evidence 和 Context Package 不依赖这个 Adapter。它不属于当前 MVP、默认入口或核心验收，未来是否启用需要单独评审。

当前提供：

- Plane Issue 类型。
- 创建、查询和更新 Issue 的接口。
- Plane API v2 的真实 HTTP 客户端，使用 `X-Api-Key` 鉴权。
- Plane 上游 `TIssue`、`IProject` 和 `IWorkspace` 类型通过 `packages/plane-reuse` 导出。
- v2 Webhook 事件结构。
- 基于 `eventId` 的幂等账本。
- Mock Plane Client 和 Webhook Processor。

`PlaneHttpClient` 使用 `/api/v2/` 接口和可配置的 `baseUrl`，适用于 Plane Cloud 和自托管实例。Adapter 不保存 Agent Run 或 Evidence，也不改变 Daily 本地对象的生命周期。

## 幂等规则

- `eventId` 用于识别同一个业务事件。
- `deliveryId` 用于记录每次投递尝试。
- 重试同一个 `eventId` 不会重复触发同步动作。

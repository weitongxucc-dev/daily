# Plane Adapter

Plane Adapter 将 Plane API v2 和 v2 Webhook 事件映射到桌面客户端的领域对象。

当前提供：

- Plane Issue 类型。
- 创建、查询和更新 Issue 的接口。
- v2 Webhook 事件结构。
- 基于 `eventId` 的幂等账本。
- Mock Plane Client 和 Webhook Processor。

真实 API 调用将在后续接入。Adapter 不保存 Agent Run 或 Evidence，它只负责 Plane 工作项同步。

## 幂等规则

- `eventId` 用于识别同一个业务事件。
- `deliveryId` 用于记录每次投递尝试。
- 重试同一个 `eventId` 不会重复触发同步动作。

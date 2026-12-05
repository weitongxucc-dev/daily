# Connector Gateway

Connector Gateway 是桌面客户端调用外部系统和本地工具的统一接口。

当前提供纯 TypeScript 的合约、Local Files 实现和 mock 适配器。Local Files 只读取用户明确选择的本地工作区，不依赖外部凭证或网络。

## 首批连接器

- MCP
- REA
- GitHub
- Local Files

每个连接器需要声明能力、读写权限、数据位置、Runtime 要求、分页、取消、Evidence 产出和审批要求。

## 示例

```ts
import { MockReaTransport, ReaConnector } from "./src";

const connector = new ReaConnector(new MockReaTransport());
const result = await connector.call({
  capability: "analyze",
  input: { targetPath: "/tmp/app.asar", question: "How does search work?" },
  context: {
    workspaceId: "workspace-demo",
    actorId: "user-demo",
    idempotencyKey: "run-demo:rea:1",
  },
});

console.log(result.evidence);
```

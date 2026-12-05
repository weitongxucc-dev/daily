# Connector Gateway

Connector Gateway 是桌面客户端调用外部系统和本地工具的统一接口。

当前提供纯 TypeScript 的合约、Local Files 实现、REA CLI Transport 和 mock 适配器。Local Files 只读取用户明确选择的本地工作区，不依赖外部凭证或网络。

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

## REA CLI Transport

`ReaCliTransport` 使用受控的子进程调用本地 REA CLI。命令通过 `spawn` 直接启动，始终关闭 shell，分析输入以单个 JSON 文档写入 stdin。CLI 应在 stdout 返回一个 JSON 对象，字段与 `ReaAnalyzeOutput` 相同。也可以返回 `{ "output": <ReaAnalyzeOutput> }`。

```ts
import { ReaCliTransport, ReaConnector } from "./src";

const connector = new ReaConnector(new ReaCliTransport({
  command: "/opt/rea/bin/rea",
  args: ["analyze", "--json"],
  cwd: "/tmp/rea-workspace",
  timeoutMs: 120_000,
}));
```

`targetPath`、`question`、`provider` 和 `detail` 只会出现在 stdin JSON 中，不会拼接进命令行参数。Transport 会把超时、非零退出、无效 JSON、无效结果和超出输出上限映射为 `ConnectorError`，错误信息不会包含 stderr 或输入内容。`context.signal` 可取消运行中的子进程。

桌面 Runtime 通过 `DailyRuntimeService` 的第二个参数注入 `reaCli` 或 `reaTransport`，默认仍使用 mock，因此接入外部 CLI 不要求修改界面。

真实 REA CLI 的命令名称、参数、stdin 协议、stdout schema 和 provider 字段语义需要由实际 REA 版本确认。本仓库测试使用临时可执行脚本，没有连接真实 REA 服务。

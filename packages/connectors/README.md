# Connector Gateway

Connector Gateway 是桌面客户端调用外部系统和本地工具的统一接口。

当前提供纯 TypeScript 的合约、Local Files 实现、REA CLI Transport 和 mock 适配器。Local Files 只读取用户明确选择的本地工作区，不依赖外部凭证或网络。

## 首批连接器

- MCP
- REA
- GitHub
- Local Files

每个连接器需要声明能力、读写权限、数据位置、Runtime 要求、分页、取消、Evidence 产出和审批要求。

## GitHub 只读 Connector

`GitHubReadOnlyConnector` 只调用 GitHub REST API 的 `GET` 端点，支持仓库文件、Issue、Pull Request 和提交记录读取。HTTP 客户端和 token provider 由 Runtime 注入，token 只在单次请求的 Authorization header 中使用，不会进入输出、错误或 Evidence。列表请求会按 GitHub `Link` 响应头读取后续页面，并在达到 `maxPages` 时将 Evidence 的 coverage 标记为 `partial`。

```ts
import { GitHubReadOnlyConnector } from "./src";

const connector = new GitHubReadOnlyConnector({
  httpClient: { fetch: (url, init) => fetch(url, init) },
  tokenProvider: { getToken: async () => process.env.GITHUB_TOKEN },
});
```

只读请求会把 401、403 权限拒绝、404、429 或 GitHub rate limit 映射为不包含凭据的 `ConnectorError`，成功结果会生成包含 `sourceRef`、`sourceLocation`、`coverage` 和 SHA-256 `digest`/`targetDigest` 的 `EvidenceDraft`。空结果仍会生成 Evidence，并记录未知项。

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

`ReaCliTransport` 使用受控的子进程调用本地 REA CLI。命令通过 `spawn` 直接启动，始终关闭 shell。默认的 `json-stdin` 协议保留 Daily 的测试和自定义 CLI 兼容方式，分析输入以单个 JSON 文档写入 stdin。真实 REA CLI 使用 `rea-cli-json` 协议，目标路径通过 `{targetPath}` 参数占位符传入，CLI 在 stdout 返回完整 Evidence JSON。

```ts
import { ReaCliTransport, ReaConnector } from "./src";

const connector = new ReaConnector(new ReaCliTransport({
  command: "rea",
  protocol: "rea-cli-json",
  args: ["analyze-javascript-application", "{targetPath}", "--json"],
  cwd: "/tmp/rea-workspace",
  timeoutMs: 120_000,
}));
```

`{targetPath}`、`{question}`、`{provider}` 和 `{detail}` 是受控的参数占位符。只有 `rea-cli-json` 会展开它们，参数始终作为独立 argv 传入，不经过 shell。真实 REA 的 JavaScript 分析命令需要目标路径作为位置参数，问题文本是 Daily 的上下文，不会自动伪造为 REA 未声明的 `--question` 选项。

`checkReaCliCompatibility` 会运行只读的 `rea --version --json` 探测。探测成功只说明命令可执行并返回版本 JSON，`analysisProtocol` 仍为 `unverified`，不会被当作真实目标分析验证。Transport 会把超时、非零退出、无效 JSON、无效结果和超出输出上限映射为 `ConnectorError`，真实 REA 的结构化错误码会保存在 `details.reaCode`、`details.reaMessage` 和 `details.reaDetails` 中，stderr 和输入内容不会进入错误。

桌面 Runtime 通过 `DailyRuntimeService` 的第二个参数注入 `reaCli` 或 `reaTransport`，默认仍使用 mock，因此接入外部 CLI 不要求修改界面。

协议检查、Evidence 字段映射、结构化错误码和失败诊断见 [`docs/rea-cli-compatibility.md`](docs/rea-cli-compatibility.md)。测试使用 [`fixtures/rea-cli/rea-fixture.mjs`](fixtures/rea-cli/rea-fixture.mjs) 模拟官方协议边界，不代表真实 REA 服务已经连接。

# REA CLI 兼容性检查

## 已确认的官方协议

REA 官方仓库的 CLI 指南记录了以下调用形态。

```sh
rea analyze-javascript-application /absolute/path/to/app --json
```

目标路径是位置参数。`--json` 使 stdout 成为单个 JSON 文档。REA 的 JSON 请求参数在支持请求对象的命令中才可以使用 `-` 从 stdin 读取，JavaScript 应用分析命令本身不把 Daily 的 `{ targetPath, question }` 对象作为 stdin 协议。

Evidence 的稳定字段使用 snake_case。兼容层读取 `evidence_id`、`normalized_result`、`raw_result`、`coverage`、`limitations`、`unknowns`、`provider`、`provider_version` 和 `target_digest`，同时保留旧 fixture 使用的 camelCase 字段。`raw_result: null` 表示没有独立的 provider 原始结果。`normalized_result`、coverage、限制和未知项仍直接作为 Daily Evidence 的来源。

当前 `rea-agents@7.0.0` 的真实 stdout 会包含多行 JSON 进度记录，最后一行是带 `summary` 的完整结果。Daily 的 `rea-cli-json` Transport 会跳过进度记录，解析最终结果，并将 `summary.evidence_id`、`summary.normalized_result` 和 Provider 元数据映射为统一的 `ReaAnalyzeOutput`。只有最终结果通过结构校验时，Run 才会进入完成状态。

失败时 REA 以非零退出状态结束。结构化错误通常在 stdout 的 `{ "error": { "code", "message", "details" } }` 中返回。CLI 参数错误使用 `PARSE_ERROR`，请求或输入契约错误使用 `invalid_request`，还可能出现 `provider_unavailable`、`resource_constraint`、`cancelled` 和 `cleanup_incomplete`。Transport 保留退出码和信号，并把 REA 错误放入 `ConnectorError.shape.details`，不会把 stderr 或输入内容写入诊断。

## Daily 配置

```ts
new ReaCliTransport({
  command: "/absolute/path/to/rea",
  protocol: "rea-cli-json",
  args: ["analyze-javascript-application", "{targetPath}", "--json"],
});
```

使用 `npx` 时需要把包管理器参数也作为独立参数传入，例如 `command: "npx"`、`args: ["-y", "rea-agents@7.0.0", "analyze-javascript-application", "{targetPath}", "--json"]`，并为版本探测设置 `versionArgs: ["-y", "rea-agents@7.0.0", "--version", "--json"]`。生产环境建议使用已安装且版本固定的 `rea` 可执行文件。参数占位符不能出现在 shell 字符串中，也不能把路径拼成一个参数模板。

调用 `checkReaCliCompatibility` 或 `ReaCliTransport.health()` 可以执行版本探测。

```ts
const report = await checkReaCliCompatibility({ command: "/absolute/path/to/rea" });
// report.available === true only means `rea --version --json` succeeded.
// report.analysisProtocol === "unverified" until a real target run is performed.
```

## 本地验证状态

截至 2026-12-06，本工作区没有固定安装的 `rea` 或 `rea-cli` 可执行文件。通过 `npx -y rea-agents@7.0.0` 的版本探测和最小 JavaScript 目标分析均已成功，Daily Runtime 端到端调用也已成功。实际 Daily 桌面源码目录的完整分析曾超过本轮执行时间，因此仍需在目标设备上单独记录完整项目验收。兼容性测试保留命令不可用、版本探测超时、非零退出、无效 JSON、无效 Evidence 和 REA 结构化错误码的诊断路径。

运行真实检查时，先确认命令和版本，再对一个已授权的最小 JavaScript 目录执行一次目标分析。只有这两步都完成后，才能把 workspace 标记为真实 REA 已验证。

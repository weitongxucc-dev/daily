import assert from "node:assert/strict";
import { McpConnector, McpConnectorRegistry, type McpTransport } from "./mcp.ts";
import { ConnectorError, type ConnectorContext } from "./contracts.ts";

const definition = {
  id: "mcp-test",
  name: "MCP Test",
  kind: "mcp" as const,
  version: "1.0.0",
  dataLocality: "local" as const,
  runtimeRequirements: [],
  capabilities: [{ name: "echo", description: "Echo", access: "read" as const, inputSchema: {}, outputSchema: {}, producesEvidence: false, supportsCancellation: true, supportsPagination: false, requiresApproval: false }],
};
const context: ConnectorContext = { workspaceId: "workspace", actorId: "test", idempotencyKey: "mcp-test-1" };

const transport: McpTransport = {
  request: async <TOutput>(method: string) => method === "tools/list" ? [{ name: "echo" }] as TOutput : { ok: true } as TOutput,
};
const connector = new McpConnector(definition, transport, { timeoutMs: 100 });
const registry = new McpConnectorRegistry();
registry.register(connector);
assert.deepEqual(registry.list().map((item) => item.id), ["mcp-test"]);
assert.deepEqual((await registry.health())["mcp-test"].ok, true);
assert.throws(() => registry.register(connector), /already registered/);
assert.deepEqual((await connector.call({ capability: "echo", input: {}, context })).output, { ok: true });

const slow: McpTransport = { request: async <TOutput>(_method: string, _params: Record<string, unknown>, requestContext: ConnectorContext) => new Promise<TOutput>((_resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("slow")), 200);
  requestContext.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("aborted")); }, { once: true });
}) };
await assert.rejects(() => new McpConnector(definition, slow, { timeoutMs: 10 }).call({ capability: "echo", input: {}, context }), (error: unknown) => error instanceof ConnectorError && error.shape.code === "mcp_timeout");

const controller = new AbortController();
controller.abort();
await assert.rejects(() => new McpConnector(definition, slow, { timeoutMs: 100 }).call({ capability: "echo", input: {}, context: { ...context, signal: controller.signal } }), (error: unknown) => error instanceof ConnectorError && error.shape.code === "mcp_cancelled");

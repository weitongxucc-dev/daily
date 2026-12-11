import { McpConnector, McpConnectorRegistry } from "./mcp.ts";
import { mcpUrl, useConnector } from "./http-session.mjs";
import type { ConnectorCallRequest, ConnectorCallResponse, ConnectorContext } from "./contracts.ts";

export interface McpToolBinding {
  id: string;
  name: string;
  url: string;
  tool: string;
  args: Record<string, unknown>;
  enabled: boolean;
}

export function toolBinding(input: McpToolBinding): McpToolBinding {
  if (!/^mcp:[a-f0-9-]{36}$/.test(input.id) || typeof input.enabled !== "boolean" ||
      typeof input.name !== "string" || !input.name.trim() || input.name.length > 128 ||
      typeof input.tool !== "string" || !/^[\w.:-]{1,128}$/.test(input.tool) ||
      !input.args || typeof input.args !== "object" || Array.isArray(input.args) ||
      JSON.stringify(input.args).length > 8192) throw Error("MCP 工具名称、参数或启用状态无效");
  return { id: input.id, name: input.name.trim(), url: mcpUrl(input.url), tool: input.tool,
    args: structuredClone(input.args), enabled: input.enabled };
}

export async function checkTool(binding: McpToolBinding, options?: { signal?: AbortSignal; check?: () => void }) {
  const tools = await useConnector(binding, "list", {}, options);
  if (!tools.some((t) => t.name === binding.tool)) throw Error("服务未提供这个只读工具");
  return tools;
}

// Both desktop runtimes resolve the binding again at the wire boundary. A
// disabled or removed grant cannot survive in a queued run or catalog response.
export function registerTool(registry: McpConnectorRegistry, binding: McpToolBinding, current: () => McpToolBinding | undefined) {
  function check() {
    const live = current();
    if (!live?.enabled || live.id !== binding.id || live.url !== binding.url || live.tool !== binding.tool)
      throw Error("MCP 工具已停用或移除");
  }
  class EvidenceTool extends McpConnector {
    override async call<I, O>(request: ConnectorCallRequest<I>): Promise<ConnectorCallResponse<O>> {
      check();
      const result = await super.call<I, O>(request);
      return { ...result, evidence: [{ sourceRef: binding.id, sourceType: "mcp", sourceLocation: binding.tool,
        capturedAt: new Date().toISOString(), observationType: "Observed", content: result.output, provider: binding.name }] };
    }
  }
  const connector = new EvidenceTool({ id: binding.id, name: binding.name, kind: "mcp", version: "1",
    dataLocality: ["localhost", "127.0.0.1", "[::1]"].includes(new URL(binding.url).hostname) ? "local" : "remote",
    runtimeRequirements: ["streamable-http"], capabilities: [{ name: binding.tool, description: binding.name,
      access: "read", inputSchema: { type: "object" }, outputSchema: { type: "string" }, producesEvidence: true,
      requiresApproval: false, supportsCancellation: true, supportsPagination: false }] }, {
    async request<O>(method: string, _params: Record<string, unknown>, context: ConnectorContext): Promise<O> {
      check();
      const options = { signal: context.signal, check };
      if (method === "tools/list") return await checkTool(binding, options) as O;
      return await useConnector(binding, "call", { tool: binding.tool, args: binding.args }, options) as O;
    }
  });
  registry.register(connector);
  return connector;
}

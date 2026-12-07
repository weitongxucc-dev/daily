import {
  ConnectorError,
} from "./contracts.ts";
import type {
  ConnectorClient,
  ConnectorContext,
  ConnectorDefinition,
  ConnectorCallRequest,
  ConnectorCallResponse,
} from "./contracts.ts";

export interface McpTransport {
  request<TOutput>(
    method: string,
    params: Record<string, unknown>,
    context: ConnectorContext,
  ): Promise<TOutput>;
  close?(): Promise<void>;
}

export interface McpConnectorOptions {
  timeoutMs?: number;
}

export class McpConnector implements ConnectorClient {
  private readonly definition: ConnectorDefinition;
  private readonly transport: McpTransport;
  private readonly timeoutMs: number;

  constructor(definition: ConnectorDefinition, transport: McpTransport, options: McpConnectorOptions = {}) {
    this.definition = definition;
    this.transport = transport;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1) throw new Error("MCP timeout must be a positive integer");
  }

  describe(): ConnectorDefinition {
    return this.definition;
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    try {
      await this.transport.request("tools/list", {}, {
        workspaceId: "health-check",
        actorId: "system",
        idempotencyKey: `health:${this.definition.id}`,
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }

  async call<TInput, TOutput>(
    request: ConnectorCallRequest<TInput>,
  ): Promise<ConnectorCallResponse<TOutput>> {
    const capability = this.definition.capabilities.find(
      (item) => item.name === request.capability,
    );
    if (!capability) {
      throw new ConnectorError({
        code: "capability_not_found",
        message: `MCP capability not found: ${request.capability}`,
        retryable: false,
      });
    }

    if (request.context.signal?.aborted) throw new ConnectorError({ code: "mcp_cancelled", message: "MCP request was cancelled.", retryable: false, details: { capability: request.capability } });
    const controller = new AbortController();
      if (request.context.signal?.aborted) throw new ConnectorError({ code: "mcp_cancelled", message: "MCP request was cancelled.", retryable: false, details: { capability: request.capability } });
      let timedOut = false;
      const onAbort = () => controller.abort();
      request.context.signal?.addEventListener("abort", onAbort, { once: true });
      const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, this.timeoutMs);
      try {
        const output = await this.transport.request<TOutput>(request.capability, request.input as Record<string, unknown>, { ...request.context, signal: controller.signal });
        return { callId: request.context.idempotencyKey, output };
      } catch (error) {
        if (timedOut) throw new ConnectorError({ code: "mcp_timeout", message: "MCP request timed out.", retryable: true, details: { capability: request.capability, timeoutMs: this.timeoutMs } });
        if (request.context.signal?.aborted) throw new ConnectorError({ code: "mcp_cancelled", message: "MCP request was cancelled.", retryable: false, details: { capability: request.capability } });
        throw new ConnectorError({ code: "mcp_request_failed", message: error instanceof Error ? error.message : String(error), retryable: true, details: { capability: request.capability } });
      } finally {
        clearTimeout(timeout);
        request.context.signal?.removeEventListener("abort", onAbort);
      }
  }
}

/** Runtime registry for configured MCP connectors and their advertised capabilities. */
export class McpConnectorRegistry {
  private readonly connectors = new Map<string, McpConnector>();

  register(connector: McpConnector): void {
    const id = connector.describe().id;
    if (this.connectors.has(id)) throw new Error(`MCP connector already registered: ${id}`);
    this.connectors.set(id, connector);
  }

  unregister(id: string): boolean {
    return this.connectors.delete(id);
  }

  get(id: string): McpConnector | undefined {
    return this.connectors.get(id);
  }

  list(): readonly ConnectorDefinition[] {
    return [...this.connectors.values()].map((connector) => connector.describe());
  }

  async health(): Promise<Readonly<Record<string, { ok: boolean; message?: string }>>> {
    const entries = await Promise.all([...this.connectors.entries()].map(async ([id, connector]) => [id, await connector.health()] as const));
    return Object.fromEntries(entries);
  }
}

export class MockMcpTransport implements McpTransport {
  private readonly responses: Record<string, unknown>;

  constructor(responses: Record<string, unknown> = {}) {
    this.responses = responses;
  }

  async request<TOutput>(method: string): Promise<TOutput> {
    if (!(method in this.responses)) {
      throw new Error(`Mock MCP method has no response: ${method}`);
    }
    return this.responses[method] as TOutput;
  }
}
